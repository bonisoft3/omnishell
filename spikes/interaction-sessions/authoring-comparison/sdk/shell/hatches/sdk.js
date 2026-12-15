var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/events.js
function on(target, type, listener, options) {
  target.addEventListener(type, listener, options);
  return () => target.removeEventListener(type, listener, options);
}
function onDocument(doc, type, listener, capture = false) {
  let types = documentListeners.get(doc);
  if (!types) {
    documentListeners.set(doc, types = /* @__PURE__ */ new Map());
  }
  const key = capture ? `${type} capture` : type;
  let shared2 = types.get(key);
  if (!shared2) {
    const listeners2 = /* @__PURE__ */ new Set();
    shared2 = {
      listeners: listeners2,
      // Like the browser's, a listener added while the event runs waits for
      // the next one, one removed is skipped, and one that throws stops none.
      dispatch: (event) => {
        for (const next2 of [...listeners2]) {
          if (listeners2.has(next2)) {
            try {
              next2(event);
            } catch (error) {
              if (typeof reportError === "function") {
                reportError(error);
              } else {
                setTimeout(() => {
                  throw error;
                });
              }
            }
          }
        }
      }
    };
    types.set(key, shared2);
    doc.addEventListener(type, shared2.dispatch, capture);
  }
  const { listeners, dispatch } = shared2;
  const own = listener;
  listeners.add(own);
  return () => {
    listeners.delete(own);
    if (!listeners.size && types.get(key) === shared2) {
      types.delete(key);
      doc.removeEventListener(type, dispatch, capture);
    }
  };
}
function isComposing(event) {
  const key = "nativeEvent" in event ? event.nativeEvent : event;
  return key.isComposing === true || key.keyCode === 229;
}
var documentListeners;
var init_events = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/events.js"() {
    documentListeners = /* @__PURE__ */ new WeakMap();
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/env.js
function isIOS() {
  return isBrowser && (/iP(hone|ad|od)/.test(navigator.platform) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isAndroid() {
  return isBrowser && /Android/i.test(navigator.userAgent);
}
function isRTL(el) {
  return !!el && isBrowser && getComputedStyle(el).direction === "rtl";
}
function cssSupports(property, value) {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports(property, value);
}
var isBrowser;
var init_env = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/env.js"() {
    isBrowser = typeof window !== "undefined" && typeof document !== "undefined";
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/style.js
function setStyle(el, name, value) {
  const previous = el.style.getPropertyValue(name);
  const priority = el.style.getPropertyPriority(name);
  el.style.setProperty(name, value);
  const ours = el.style.getPropertyValue(name);
  return () => {
    if (el.style.getPropertyValue(name) !== ours) {
      return;
    }
    if (previous) {
      el.style.setProperty(name, previous, priority);
    } else {
      el.style.removeProperty(name);
    }
  };
}
function registerUninherited(names4) {
  if (typeof CSS === "undefined" || !CSS.registerProperty) {
    return;
  }
  for (const name of names4) {
    if (registered.has(name)) {
      continue;
    }
    registered.add(name);
    try {
      CSS.registerProperty({ name, syntax: "*", inherits: false });
    } catch {
    }
  }
}
function pageNonce(doc) {
  if (nonces.has(doc)) {
    return nonces.get(doc);
  }
  let meta;
  for (let at = doc; at && !meta; at = at.defaultView?.frameElement?.ownerDocument) {
    meta = at.head?.querySelector('meta[property="csp-nonce"]');
  }
  if (!meta) {
    return null;
  }
  const nonce = meta.nonce || meta.getAttribute("nonce") || "";
  nonces.set(doc, nonce);
  return nonce;
}
function writeStyle(doc, id, css2) {
  if (!doc.head) {
    return;
  }
  const view2 = doc.defaultView;
  const nonce = pageNonce(doc);
  if (nonce === "" && view2 && "adoptedStyleSheets" in doc) {
    doc.getElementById(id)?.remove();
    adoptStyle(doc, view2, id, css2);
  } else {
    appendStyle(doc, id, css2, nonce);
  }
}
function appendStyle(doc, id, css2, nonce) {
  const existing = doc.getElementById(id);
  if (existing && (!nonce || existing.nonce === nonce)) {
    if (styleText.get(existing) === css2) {
      return;
    }
    if (existing.textContent !== css2) {
      existing.textContent = css2;
    }
    styleText.set(existing, css2);
    return;
  }
  const style = doc.createElement("style");
  style.id = id;
  if (nonce) {
    style.nonce = nonce;
  }
  style.textContent = css2;
  styleText.set(style, css2);
  if (existing) {
    existing.replaceWith(style);
    return;
  }
  const ours = doc.head.querySelectorAll(':scope > style[id^="ui-sdk-"]');
  if (ours.length) {
    ours[ours.length - 1].after(style);
  } else {
    doc.head.prepend(style);
  }
}
function adoptStyle(doc, view2, id, css2) {
  let sheets2 = adopted().get(doc);
  if (!sheets2) {
    adopted().set(doc, sheets2 = /* @__PURE__ */ new Map());
  }
  let entry = sheets2.get(id);
  if (!entry) {
    sheets2.set(id, entry = { sheet: new view2.CSSStyleSheet(), css: "" });
  }
  if (entry.css !== css2) {
    entry.sheet.replaceSync(css2);
    entry.css = css2;
  }
  if (!doc.adoptedStyleSheets.includes(entry.sheet)) {
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, entry.sheet];
  }
}
function enforceHidden(doc) {
  writeStyle(doc, "ui-sdk-hidden", hiddenRule);
}
function ahead(work) {
  if (typeof window === "undefined") {
    return;
  }
  if (!performance.getEntriesByType("paint").length) {
    work();
  } else if (queued) {
    queued.push(work);
  } else {
    queued = [work];
    (window.requestIdleCallback ?? setTimeout)(() => {
      const jobs = queued;
      queued = void 0;
      jobs.forEach((job) => job());
    });
  }
}
function afterPaint(work) {
  let timer;
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(work);
  });
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}
var registered, adopted, nonces, styleText, hiddenRule, queued, entering, visuallyHiddenStyle;
var init_style = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/style.js"() {
    registered = /* @__PURE__ */ new Set();
    adopted = () => globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.styles@1")] ??= /* @__PURE__ */ new WeakMap();
    nonces = /* @__PURE__ */ new WeakMap();
    styleText = /* @__PURE__ */ new WeakMap();
    hiddenRule = '@layer ui-sdk { :where([data-slot][hidden]:not([hidden="until-found"])) { display: none !important } }';
    entering = /* @__PURE__ */ new WeakSet();
    visuallyHiddenStyle = "position:absolute;inset:0;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap";
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/sides.js
function physicalSide(side, rtl = false) {
  if (side === "start" || side === "inline-start") {
    return rtl ? "right" : "left";
  }
  if (side === "end" || side === "inline-end") {
    return rtl ? "left" : "right";
  }
  return side;
}
var isLogical, opposite;
var init_sides = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/sides.js"() {
    isLogical = (side) => side === "start" || side === "end" || side === "inline-start" || side === "inline-end";
    opposite = {
      top: "bottom",
      bottom: "top",
      left: "right",
      right: "left"
    };
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/announce.js
var announce_exports = {};
__export(announce_exports, {
  announce: () => announce,
  prepareAnnouncements: () => prepareAnnouncements,
  setAnnouncer: () => setAnnouncer
});
function setAnnouncer(announce2) {
  announcer = announce2;
}
function regionIn(doc, priority) {
  let found2 = regions.get(doc);
  if (!found2) {
    regions.set(doc, found2 = {});
  }
  const existing = found2[priority];
  if (existing?.isConnected) {
    return existing;
  }
  const region = doc.createElement("div");
  region.setAttribute("role", priority === "assertive" ? "alert" : "status");
  region.setAttribute("aria-live", priority);
  region.setAttribute("aria-atomic", "true");
  region.setAttribute(
    "data-ui-sdk-announcer",
    priority === "assertive" ? "assertive" : ""
  );
  region.style.cssText = `${visuallyHiddenStyle};position:fixed`;
  doc.body.append(region);
  found2[priority] = region;
  return region;
}
function prepareAnnouncements(doc) {
  if (announcer || !doc.body) {
    return;
  }
  regionIn(doc, "polite");
  regionIn(doc, "assertive");
}
function announce(text, {
  priority = "polite",
  doc = typeof document === "undefined" ? void 0 : document
} = {}) {
  if (!text) {
    return;
  }
  if (announcer) {
    return announcer(text, priority);
  }
  if (!doc?.body) {
    return;
  }
  const region = regionIn(doc, priority);
  region.textContent = "";
  const waiting = timers.get(region) ?? {};
  timers.set(region, waiting);
  clearTimeout(waiting.pending);
  clearTimeout(waiting.clearing);
  waiting.pending = setTimeout(() => {
    region.textContent = text;
    waiting.clearing = setTimeout(() => {
      region.textContent = "";
    }, 7e3);
  }, 100);
}
var regions, announcer, timers;
var init_announce = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/announce.js"() {
    init_style();
    regions = /* @__PURE__ */ new WeakMap();
    timers = /* @__PURE__ */ new WeakMap();
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/handoff.js
function handoff(input2) {
  if (!input2.towardMore) {
    return input2.scrollAtStart ? "sheet" : "scroll";
  }
  return !input2.atLargest && input2.expandOnScroll ? "sheet" : "scroll";
}
var init_handoff = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/handoff.js"() {
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/projection.js
function projectDistance(velocity, rate) {
  return velocity * rate / (1 - rate);
}
function chooseSnapTarget(input2) {
  const { extent, velocity, candidates: candidates2 } = input2;
  if (Math.abs(velocity) < input2.minFlingVelocity) {
    return nearestIndex(candidates2, extent);
  }
  const projected = extent + projectDistance(velocity, input2.rate);
  const nextInDirection = firstBeyond(candidates2, extent, Math.sign(velocity));
  let target = nearestIndex(candidates2, projected);
  const isBehind = velocity > 0 ? candidates2[target] <= extent + 0.5 : candidates2[target] >= extent - 0.5;
  if (isBehind && nextInDirection !== -1) {
    target = nextInDirection;
  }
  if (!input2.skipSnapPoints && nextInDirection !== -1) {
    target = velocity > 0 ? Math.min(target, nextInDirection) : Math.max(target, nextInDirection);
  }
  return target;
}
function nearestIndex(candidates2, value) {
  let best = 0;
  for (let index = 1; index < candidates2.length; index++) {
    if (Math.abs(candidates2[index] - value) < Math.abs(candidates2[best] - value)) {
      best = index;
    }
  }
  return best;
}
function firstBeyond(candidates2, extent, direction) {
  if (direction > 0) {
    return candidates2.findIndex((candidate) => candidate > extent + 0.5);
  }
  for (let index = candidates2.length - 1; index >= 0; index--) {
    if (candidates2[index] < extent - 0.5) {
      return index;
    }
  }
  return -1;
}
var init_projection = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/projection.js"() {
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/rubber-band.js
function rubberBand(overshoot, dimension, coefficient = iosRubberBandCoefficient) {
  if (overshoot <= 0) {
    return 0;
  }
  return (1 - 1 / (overshoot * coefficient / dimension + 1)) * dimension;
}
function rubberBandInverse(shown, dimension, coefficient = iosRubberBandCoefficient) {
  if (shown <= 0) {
    return 0;
  }
  const ratio = Math.min(shown / dimension, 0.999999);
  return (1 / (1 - ratio) - 1) * dimension / coefficient;
}
function rubberBandSlope(overshoot, dimension, coefficient = iosRubberBandCoefficient) {
  if (overshoot <= 0) {
    return 1;
  }
  const base = overshoot * coefficient / dimension + 1;
  return coefficient / (base * base);
}
var iosRubberBandCoefficient;
var init_rubber_band = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/rubber-band.js"() {
    iosRubberBandCoefficient = 0.55;
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/spring.js
function solveSpring(response, dampingRatio, displacement, velocity) {
  const omega = 2 * Math.PI / (response * 1e3);
  const zeta = dampingRatio;
  if (Math.abs(zeta - 1) < 1e-6) {
    return criticallyDamped(omega, displacement, velocity);
  }
  if (zeta < 1) {
    return underdamped(omega, zeta, displacement, velocity);
  }
  return overdamped(omega, zeta, displacement, velocity);
}
function underdamped(omega, zeta, x0, v0) {
  const decay = zeta * omega;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  const b = (v0 + decay * x0) / damped;
  return {
    position: (t) => Math.exp(-decay * t) * (x0 * Math.cos(damped * t) + b * Math.sin(damped * t)),
    velocity: (t) => {
      const cos = Math.cos(damped * t);
      const sin = Math.sin(damped * t);
      return Math.exp(-decay * t) * ((b * damped - decay * x0) * cos - (x0 * damped + decay * b) * sin);
    }
  };
}
function criticallyDamped(omega, x0, v0) {
  const b = v0 + omega * x0;
  return {
    position: (t) => Math.exp(-omega * t) * (x0 + b * t),
    velocity: (t) => Math.exp(-omega * t) * (b - omega * (x0 + b * t))
  };
}
function overdamped(omega, zeta, x0, v0) {
  const root = Math.sqrt(zeta * zeta - 1);
  const fast = -omega * (zeta + root);
  const slow = -omega * (zeta - root);
  const slowWeight = (v0 - fast * x0) / (slow - fast);
  const fastWeight = x0 - slowWeight;
  return {
    position: (t) => slowWeight * Math.exp(slow * t) + fastWeight * Math.exp(fast * t),
    velocity: (t) => slowWeight * slow * Math.exp(slow * t) + fastWeight * fast * Math.exp(fast * t)
  };
}
function settleTime(solver, {
  positionTolerance = 0.5,
  velocityTolerance = 0.02,
  step = 1,
  limit = 1e4
} = {}) {
  for (let t = 0; t <= limit; t += step) {
    if (Math.abs(solver.position(t)) <= positionTolerance && Math.abs(solver.velocity(t)) <= velocityTolerance) {
      return t;
    }
  }
  return limit;
}
function springLinearEasing(solver, from, to, duration, step = 1e3 / 120) {
  const distance = to - from;
  if (Math.abs(distance) < 1e-6) {
    return "linear";
  }
  const stops2 = [];
  for (let t = 0; t < duration; t += step) {
    stops2.push(round(1 + solver.position(t) / distance));
  }
  stops2.push("1");
  return `linear(${stops2.join(", ")})`;
}
function round(value) {
  return String(Math.round(value * 1e4) / 1e4);
}
var init_spring = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/spring.js"() {
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/machine.js
function initialState(extent, restingIndex) {
  return { phase: "idle", extent, restingIndex };
}
function next(state, event, config) {
  switch (event.type) {
    case "down":
      return onDown(state, event, config);
    case "move":
      return onMove(state, event, config);
    case "up":
      return onUp(state, event, config);
    case "settled":
      return onSettled(state);
    case "rest":
      return onRest(state, event, config);
    case "snap-to":
      return onSnapTo(state, event, config);
    case "nudge":
      return onNudge(state, event, config);
    case "close":
      return settleTo(state, config, {
        targetIndex: -1,
        motion: currentMotion(state, event.time),
        time: event.time,
        reason: "imperative",
        outcome: { type: "dismiss", reason: "imperative" }
      });
  }
}
function currentMotion(state, time) {
  if (state.phase !== "settling") {
    return { extent: state.extent, velocity: 0 };
  }
  const solver = solveSpring(
    state.response,
    state.dampingRatio,
    state.from - state.to,
    state.velocity
  );
  const elapsed = Math.max(0, time - state.startTime);
  return {
    extent: state.to + solver.position(elapsed),
    velocity: solver.velocity(elapsed)
  };
}
function onDown(state, event, config) {
  const slop = event.pointer === "mouse" ? config.physics.mouseSlop : config.physics.touchSlop;
  if (state.phase === "idle" && state.restingIndex >= 0) {
    return {
      state: {
        ...state,
        phase: "pending",
        originX: event.x,
        originY: event.y,
        slop
      },
      effects: none
    };
  }
  if (state.phase !== "settling") {
    return { state, effects: none };
  }
  const { extent } = currentMotion(state, event.time);
  const dragging = {
    phase: "dragging",
    extent,
    restingIndex: state.restingIndex,
    anchorY: event.y,
    anchorExtent: unconstrainExtent(extent, config),
    lastY: event.y,
    isScrollingContent: false,
    resume: state.targetIndex >= 0 ? { index: state.targetIndex, x: event.x, y: event.y, slop } : void 0
  };
  return {
    state: dragging,
    effects: [{ type: "move", extent }]
  };
}
function onMove(state, event, config) {
  if (state.phase === "pending") {
    return leavePending(state, event, config);
  }
  if (state.phase === "scrolling" && config.contentScroll) {
    return config.contentScroll.move(state, event);
  }
  if (state.phase === "dragging") {
    return drag(state, event, config);
  }
  return { state, effects: none };
}
function leavePending(state, event, config) {
  const dx = event.x - state.originX;
  const dy = event.y - state.originY;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < state.slop) {
    return { state, effects: none };
  }
  if (Math.abs(dx) > Math.abs(dy)) {
    return {
      state: initialState(state.extent, state.restingIndex),
      effects: none
    };
  }
  const scrolling = config.contentScroll?.claim(state, event, dy < 0, config);
  if (scrolling) {
    return { state: scrolling, effects: none };
  }
  const dragging = {
    ...startDragging(state, state.originY + Math.sign(dy) * state.slop),
    lastY: event.y
  };
  const extent = constrainExtent(
    dragging.anchorExtent + (dragging.anchorY - event.y),
    config
  );
  return {
    state: { ...dragging, extent },
    effects: [{ type: "move", extent }]
  };
}
function startDragging(state, y) {
  return {
    phase: "dragging",
    extent: state.extent,
    restingIndex: state.restingIndex,
    anchorY: y,
    anchorExtent: state.extent,
    lastY: y,
    isScrollingContent: false
  };
}
function drag(from, event, config) {
  const { resume } = from;
  const state = resume && Math.max(Math.abs(event.x - resume.x), Math.abs(event.y - resume.y)) >= resume.slop ? { ...from, resume: void 0 } : from;
  const delta = state.lastY - event.y;
  const anchor = state.isScrollingContent ? { anchorY: state.lastY, anchorExtent: state.extent } : state;
  const fingerExtent = anchor.anchorExtent + (anchor.anchorY - event.y);
  const scrolled = config.contentScroll?.drag(
    state,
    event,
    delta,
    fingerExtent,
    config
  );
  if (scrolled) {
    return scrolled;
  }
  const extent = constrainExtent(fingerExtent, config);
  const dragging = {
    ...state,
    anchorY: anchor.anchorY,
    anchorExtent: anchor.anchorExtent,
    extent,
    lastY: event.y,
    isScrollingContent: false
  };
  return {
    state: dragging,
    effects: [{ type: "move", extent }]
  };
}
function onUp(state, event, config) {
  if (state.phase === "pending" || state.phase === "scrolling") {
    return {
      state: initialState(state.extent, state.restingIndex),
      effects: none
    };
  }
  if (state.phase !== "dragging") {
    return { state, effects: none };
  }
  if (state.resume) {
    return settleTo({ ...state, restingIndex: state.resume.index }, config, {
      targetIndex: state.resume.index,
      motion: { extent: state.extent, velocity: 0 },
      time: event.time,
      reason: "imperative"
    });
  }
  const released = config.contentScroll?.release(state, event, config);
  if (released) {
    return released;
  }
  const velocity = -event.velocity * bandSlope(state.extent, config);
  const candidates2 = [0, ...snapExtents(config)];
  const physics = config.physics;
  const target = {
    candidates: candidates2,
    rate: physics.projectionRate,
    minFlingVelocity: physics.minFlingVelocity,
    skipSnapPoints: physics.skipSnapPoints
  };
  const candidate = chooseSnapTarget({
    ...target,
    extent: state.extent,
    velocity
  });
  const release4 = {
    motion: { extent: state.extent, velocity },
    time: event.time,
    reason: "swipe"
  };
  if (config.dismissible) {
    if (candidate > 0) {
      return settleTo(state, config, { ...release4, targetIndex: candidate - 1 });
    }
    return settleTo(state, config, {
      ...release4,
      targetIndex: -1,
      outcome: { type: "dismiss", reason: "swipe" }
    });
  }
  const fingerExtent = state.anchorExtent + (state.anchorY - state.lastY);
  const wouldDismiss = chooseSnapTarget({
    ...target,
    extent: fingerExtent,
    velocity: -event.velocity
  }) === 0;
  const index = Math.max(0, candidate - 1);
  if (!wouldDismiss) {
    return settleTo(state, config, { ...release4, targetIndex: index });
  }
  return settleTo(state, config, {
    ...release4,
    targetIndex: 0,
    outcome: { type: "attempt-dismiss", reason: "swipe" }
  });
}
function onSettled(state) {
  if (state.phase !== "settling") {
    return { state, effects: none };
  }
  return { state: initialState(state.to, state.targetIndex), effects: none };
}
function onRest(state, event, config) {
  if (event.extent < 1 && config.dismissible) {
    return {
      state: initialState(0, -1),
      effects: [{ type: "dismiss", reason: "swipe" }]
    };
  }
  const index = nearestIndex(snapExtents(config), event.extent);
  const effects = index === state.restingIndex ? [] : [{ type: "snap", id: config.snapPoints[index].id, reason: "swipe" }];
  return { state: initialState(event.extent, index), effects };
}
function onSnapTo(state, event, config) {
  const index = config.snapPoints.findIndex((point) => point.id === event.id);
  if (index === -1 || state.phase === "dragging") {
    return { state, effects: none };
  }
  return settleTo(state, config, {
    targetIndex: index,
    motion: currentMotion(state, event.time),
    time: event.time,
    reason: event.reason
  });
}
function onNudge(state, event, config) {
  if (state.phase !== "idle" || state.restingIndex < 0) {
    return { state, effects: none };
  }
  return settleTo(state, config, {
    targetIndex: state.restingIndex,
    motion: { extent: state.extent, velocity: -nudgeVelocity },
    time: event.time,
    reason: "imperative"
  });
}
function settleTo(state, config, options) {
  const { targetIndex, motion, time, reason } = options;
  const physics = config.physics;
  const to = targetIndex < 0 ? 0 : config.snapPoints[targetIndex].extent;
  const hasMomentum = Math.abs(motion.velocity) >= physics.minFlingVelocity;
  const dampingRatio = hasMomentum ? physics.momentumDampingRatio : physics.dampingRatio;
  const settling = {
    phase: "settling",
    extent: motion.extent,
    restingIndex: state.restingIndex,
    targetIndex,
    from: motion.extent,
    to,
    velocity: motion.velocity,
    response: physics.response,
    dampingRatio,
    startTime: time
  };
  const effects = [
    {
      type: "settle",
      from: motion.extent,
      to,
      velocity: motion.velocity,
      response: physics.response,
      dampingRatio
    }
  ];
  if (targetIndex >= 0 && targetIndex !== state.restingIndex) {
    effects.push({
      type: "snap",
      id: config.snapPoints[targetIndex].id,
      reason
    });
  }
  if (options.outcome) {
    effects.push(options.outcome);
  }
  return { state: settling, effects };
}
function constrainExtent(fingerExtent, config) {
  const largest = largestExtent(config);
  const { coefficient, dimension } = band(config);
  if (fingerExtent > largest) {
    return largest + rubberBand(fingerExtent - largest, dimension, coefficient);
  }
  if (config.dismissible) {
    return Math.max(0, fingerExtent);
  }
  const smallest = config.snapPoints[0].extent;
  if (fingerExtent < smallest) {
    return smallest - rubberBand(smallest - fingerExtent, dimension, coefficient);
  }
  return fingerExtent;
}
function unconstrainExtent(extent, config) {
  const largest = largestExtent(config);
  const { coefficient, dimension } = band(config);
  if (extent > largest) {
    return largest + rubberBandInverse(extent - largest, dimension, coefficient);
  }
  const smallest = config.snapPoints[0].extent;
  if (!config.dismissible && extent < smallest) {
    return smallest - rubberBandInverse(smallest - extent, dimension, coefficient);
  }
  return extent;
}
function band(config) {
  return {
    coefficient: config.physics.rubberBand,
    dimension: config.physics.rubberBandDimension ?? config.dimension
  };
}
function bandSlope(extent, config) {
  const { coefficient, dimension } = band(config);
  const largest = largestExtent(config);
  const smallest = config.snapPoints[0].extent;
  const overshoot = extent > largest ? extent - largest : !config.dismissible && extent < smallest ? smallest - extent : 0;
  if (overshoot <= 0) {
    return 1;
  }
  return rubberBandSlope(
    rubberBandInverse(overshoot, dimension, coefficient),
    dimension,
    coefficient
  );
}
function largestExtent(config) {
  return config.snapPoints[config.snapPoints.length - 1].extent;
}
function snapExtents(config) {
  return config.snapPoints.map((point) => point.extent);
}
var none, nudgeVelocity;
var init_machine = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/machine.js"() {
    init_projection();
    init_rubber_band();
    init_spring();
    none = [];
    nudgeVelocity = 1;
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/content-scroll.js
var none2, contentScroll;
var init_content_scroll = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/content-scroll.js"() {
    init_handoff();
    init_machine();
    none2 = [];
    contentScroll = {
      // Past the slop, whether the scroll area under the finger takes the gesture.
      // Returns the scrolling state when it does.
      claim(state, event, towardMore, config) {
        if (!event.scroll) {
          return;
        }
        const owner2 = handoff({
          towardMore,
          scrollAtStart: event.scroll.atStart,
          atLargest: state.extent >= largestExtent(config) - 0.5,
          expandOnScroll: config.expandOnScroll
        });
        if (owner2 !== "scroll") {
          return;
        }
        return {
          phase: "scrolling",
          extent: state.extent,
          restingIndex: state.restingIndex,
          lastY: event.y
        };
      },
      // A move while the content scrolls. The content reached its top while the
      // finger keeps pulling down: the rest of the same gesture moves the sheet.
      move(state, event) {
        const isMovingDown = event.y > state.lastY;
        if (isMovingDown && event.scroll?.atStart) {
          return { state: startDragging(state, event.y), effects: none2 };
        }
        return { state: { ...state, lastY: event.y }, effects: none2 };
      },
      // A drag move the content takes, or undefined when the sheet moves.
      // `delta` is positive when the finger moves up, and `fingerExtent` is where
      // the finger would put the sheet.
      drag(state, event, delta, fingerExtent, config) {
        const scroll = event.scroll;
        if (!scroll) {
          return;
        }
        if (state.isScrollingContent && (delta > 0 ? !scroll.atEnd : !scroll.atStart)) {
          const effects2 = [{ type: "scroll", delta }];
          return { state: { ...state, lastY: event.y }, effects: effects2 };
        }
        const largest = largestExtent(config);
        if (!(delta > 0 && fingerExtent > largest && state.extent <= largest && !scroll.atEnd)) {
          return;
        }
        const effects = [
          { type: "scroll", delta: fingerExtent - largest }
        ];
        if (state.extent !== largest) {
          effects.unshift({ type: "move", extent: largest });
        }
        const scrolling = {
          ...state,
          extent: largest,
          anchorY: event.y,
          anchorExtent: largest,
          lastY: event.y,
          isScrollingContent: true
        };
        return { state: scrolling, effects };
      },
      // A release while the content scrolls: the sheet reached its largest snap
      // point on the way, rests there, and the content coasts.
      release(state, event, config) {
        if (!state.isScrollingContent) {
          return;
        }
        const largestIndex = config.snapPoints.length - 1;
        const effects = [
          { type: "fling-scroll", velocity: -event.velocity }
        ];
        if (state.restingIndex !== largestIndex) {
          effects.push({
            type: "snap",
            id: config.snapPoints[largestIndex].id,
            reason: "swipe"
          });
        }
        return { state: initialState(state.extent, largestIndex), effects };
      }
    };
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/physics.js
var sheetPhysics;
var init_physics = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/physics.js"() {
    sheetPhysics = {
      ios: {
        response: 0.34,
        dampingRatio: 1,
        momentumDampingRatio: 0.88,
        projectionRate: 0.99,
        minFlingVelocity: 0.5,
        skipSnapPoints: true,
        // UIKit's sheet band stops near 23pt: d 24, c 1.9 fit the recording.
        rubberBand: 1.9,
        rubberBandDimension: 24,
        touchSlop: 8,
        mouseSlop: 4,
        dim: 0.2,
        velocityHorizon: 70
      }
    };
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/snap-points.js
function snapPointId(point) {
  return String(point);
}
function snapPointExtent(point, context2) {
  if (typeof point === "number") {
    return point <= 1 ? point * context2.container : point;
  }
  if (point === "content") {
    return context2.content;
  }
  const amount = parseFloat(point);
  if (point.endsWith("rem")) {
    return amount * context2.rootFontSize;
  }
  if (point.endsWith("%")) {
    return amount / 100 * context2.container;
  }
  if (point.endsWith("px")) {
    return amount;
  }
  return NaN;
}
function resolveSnapPoints(points, context2) {
  const measured2 = points.map((value, index) => ({
    value,
    index,
    extent: Math.min(snapPointExtent(value, context2), context2.content)
  })).filter((point) => point.extent > 0).sort((a, b) => a.extent - b.extent || a.index - b.index);
  const resolved = [];
  for (const point of measured2) {
    const id = snapPointId(point.value);
    const previous = resolved[resolved.length - 1];
    if (previous && point.extent - previous.extent < 1) {
      previous.ids.push(id);
      if (point.index > previous.index) {
        Object.assign(previous, { id, value: point.value, index: point.index });
      }
      previous.extent = Math.max(previous.extent, point.extent);
      continue;
    }
    resolved.push({
      id,
      value: point.value,
      extent: Math.round(point.extent * 100) / 100,
      ids: [id],
      index: point.index
    });
  }
  return resolved.map(({ index, ...point }) => point);
}
function findSnapIndex(resolved, point) {
  if (point === null || point === void 0) {
    return -1;
  }
  const id = String(point);
  return resolved.findIndex((entry) => entry.ids.includes(id));
}
function isAtOrBelow(resolved, point, limit) {
  const below = findSnapIndex(resolved, limit);
  const index = findSnapIndex(resolved, point);
  return below >= 0 && index >= 0 && index <= below;
}
var init_snap_points = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/snap-points.js"() {
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/field.js
function isField2(target) {
  let el = target;
  while (el?.shadowRoot?.activeElement) {
    el = el.shadowRoot.activeElement;
  }
  if (!el?.tagName) {
    return false;
  }
  if (el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "IFRAME") {
    return true;
  }
  return el.tagName === "INPUT" && !keyboardless.has(el.type);
}
var keyboardless;
var init_field = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/field.js"() {
    keyboardless = /* @__PURE__ */ new Set([
      "button",
      "checkbox",
      "color",
      "file",
      "hidden",
      "image",
      "radio",
      "range",
      "reset",
      "submit"
    ]);
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/keyboard.js
function keyboardHeight(view2) {
  let before = { width: 0, height: 0 };
  const touch2 = view2.matchMedia?.("(any-pointer: coarse)");
  const fine = view2.matchMedia?.("(pointer: fine)");
  let outer = view2.outerHeight;
  return (size, event) => {
    const now = {
      width: size.width * size.scale,
      height: size.height * size.scale
    };
    if (view2.outerHeight !== outer) {
      outer = view2.outerHeight;
      if (fine?.matches && Math.abs(now.width - before.width) <= 1) {
        before = now;
      }
    }
    const moving2 = event?.type === "focusout" && isField2(event.relatedTarget);
    if (touch2 && !touch2.matches) {
      return 0;
    }
    if (!isField2(view2.document.activeElement) && !moving2) {
      if (!event?.type.startsWith("focus")) {
        before = now;
      }
      return 0;
    }
    if (Math.abs(now.width - before.width) > 1) {
      before = { width: now.width, height: size.layoutHeight * size.scale };
    }
    return Math.max(0, Math.round((before.height - now.height) / size.scale));
  };
}
function isKeyboardOpen(view2, size, keyboard) {
  return keyboard > 0 || keyboardInset(view2, size, 0) > 0;
}
function keyboardInset(view2, size, keyboard) {
  const covered = Math.max(0, size.layoutHeight - size.offsetTop - size.height);
  if (Math.abs(size.height - size.layoutHeight) <= 1) {
    pageZoom.set(view2, size.scale);
  }
  if (keyboard > 0) {
    return Math.round(Math.min(keyboard, covered));
  }
  return size.scale > (pageZoom.get(view2) ?? 1) + 0.01 ? 0 : Math.round(covered);
}
function trackKeyboard(el, onChange) {
  const view2 = el.ownerDocument.defaultView;
  const viewport = view2?.visualViewport;
  if (!view2 || !viewport) {
    return () => {
    };
  }
  let current = null;
  const write = (name, px) => {
    const value = `${px}px`;
    if (el.style.getPropertyValue(name) !== value) {
      el.style.setProperty(name, value);
    }
  };
  const apply = (size, height) => {
    const inset = keyboardInset(view2, size, 0);
    const changed2 = current !== null && inset !== current;
    current = inset;
    if (changed2) {
      onChange?.before();
    }
    write("--keyboard-inset", inset);
    write("--visual-viewport-width", Math.round(size.width));
    write("--visual-viewport-height", Math.round(size.height));
    write("--visual-viewport-top", Math.round(size.offsetTop));
    el.toggleAttribute("data-keyboard", isKeyboardOpen(view2, size, height));
    if (changed2) {
      onChange?.after();
    }
  };
  const measured2 = early3.get(view2);
  const stop = followKeyboard(
    view2,
    apply,
    measured2 && measured2.layoutHeight - measured2.offsetTop - measured2.height <= 1 ? measured2 : measureViewport(view2, viewport)
  );
  return () => {
    stop();
    for (const name of [
      "--keyboard-inset",
      "--visual-viewport-width",
      "--visual-viewport-height",
      "--visual-viewport-top"
    ]) {
      el.style.removeProperty(name);
    }
    el.removeAttribute("data-keyboard");
  };
}
function measureViewport(view2, viewport) {
  return {
    width: viewport.width,
    layoutHeight: view2.innerHeight,
    height: viewport.height,
    offsetTop: viewport.offsetTop,
    scale: viewport.scale
  };
}
function sizeOf(view2) {
  const visual = view2.visualViewport;
  if (visual) {
    return measureViewport(view2, visual);
  }
  return {
    width: view2.innerWidth,
    layoutHeight: view2.innerHeight,
    height: view2.innerHeight,
    offsetTop: 0,
    scale: 1
  };
}
function shareKeyboard(view2, size) {
  const followers = /* @__PURE__ */ new Set();
  const keyboard = keyboardHeight(view2);
  const shared2 = { followers, height: 0, stop: () => {
  } };
  const notify2 = (size2, event) => {
    const height = keyboard(size2, event);
    shared2.height = height;
    for (const follow of followers) {
      follow(size2, height, event);
    }
  };
  const measure = (event) => notify2(sizeOf(view2), event);
  const visual = view2.visualViewport;
  const stopViewport = visual ? followViewport(view2, visual, notify2) : () => {
  };
  view2.addEventListener("resize", measure);
  view2.document.addEventListener("focusin", measure);
  view2.document.addEventListener("focusout", measure);
  shared2.stop = () => {
    stopViewport();
    view2.removeEventListener("resize", measure);
    view2.document.removeEventListener("focusin", measure);
    view2.document.removeEventListener("focusout", measure);
    keyboardByView.delete(view2);
  };
  shared2.height = keyboard(size);
  keyboardByView.set(view2, shared2);
  return shared2;
}
function followKeyboard(view2, follower, size = sizeOf(view2)) {
  const shared2 = keyboardByView.get(view2) ?? shareKeyboard(view2, size);
  const { followers, stop } = shared2;
  followers.add(follower);
  follower(size, shared2.height);
  return () => {
    if (followers.delete(follower) && !followers.size) {
      stop();
    }
  };
}
function shareViewport(view2, viewport) {
  const followers = /* @__PURE__ */ new Set();
  const measure = (event) => {
    const size = measureViewport(view2, viewport);
    for (const follow of followers) {
      follow(size, event);
    }
  };
  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  const stop = () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    followersByViewport.delete(viewport);
  };
  const shared2 = { followers, stop };
  followersByViewport.set(viewport, shared2);
  return shared2;
}
function followViewport(view2, viewport, follower) {
  const { followers, stop } = followersByViewport.get(viewport) ?? shareViewport(view2, viewport);
  followers.add(follower);
  return () => {
    if (followers.delete(follower) && !followers.size) {
      stop();
    }
  };
}
function measureViewportEarly(view2) {
  const viewport = view2?.visualViewport;
  if (!view2 || !viewport || early3.has(view2)) {
    return;
  }
  early3.set(view2, measureViewport(view2, viewport));
  setTimeout(() => early3.delete(view2));
}
var pageZoom, keyboardByView, followersByViewport, early3;
var init_keyboard = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/keyboard.js"() {
    init_field();
    pageZoom = /* @__PURE__ */ new WeakMap();
    keyboardByView = /* @__PURE__ */ new WeakMap();
    followersByViewport = /* @__PURE__ */ new WeakMap();
    early3 = /* @__PURE__ */ new WeakMap();
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-axis.js
function resolveSide(side, el) {
  return physicalSide(side, isLogical(side) ? isRTL(el) : false);
}
function axisPoint(side, clientX, clientY, into) {
  const vertical = isVertical2(side);
  into.y = (vertical ? clientY : clientX) * towardEdge(side);
  into.x = vertical ? clientX : clientY;
  return into;
}
function translateValue(side, offset) {
  const value = `${Math.round(offset * towardEdge(side) * 100) / 100}px`;
  return isVertical2(side) ? `0 ${value}` : `${value} 0`;
}
function sizeAlong(el, side) {
  return isVertical2(side) ? el.offsetHeight : el.offsetWidth;
}
function scrollContext(target, sheet, side) {
  const area = scrollAreaAt(target, sheet, side);
  if (!area) {
    return null;
  }
  const { start, end } = scrollEdges(area, side);
  return { atStart: start, atEnd: end, area };
}
function scrollAreaAt(target, sheet, side) {
  const view2 = sheet.ownerDocument.defaultView;
  if (!view2 || !(target instanceof Element) || !sheet.contains(target)) {
    return null;
  }
  const vertical = isVertical2(side);
  for (let node = target; node && node !== sheet.parentElement; node = node.parentElement) {
    const scrollable = vertical ? node.scrollHeight > node.clientHeight + 1 : node.scrollWidth > node.clientWidth + 1;
    if (!scrollable || !(node instanceof HTMLElement)) {
      continue;
    }
    const overflow2 = vertical ? view2.getComputedStyle(node).overflowY : view2.getComputedStyle(node).overflowX;
    if (/auto|scroll/.test(overflow2)) {
      return node;
    }
  }
  return null;
}
function forwardScroll(area, side) {
  if (isVertical2(side)) {
    const max2 = area.scrollHeight - area.clientHeight;
    return {
      position: side === "bottom" ? area.scrollTop : max2 - area.scrollTop,
      max: max2
    };
  }
  const max = area.scrollWidth - area.clientWidth;
  const left = Math.abs(area.scrollLeft);
  const fromLeft = isRTL(area) ? max - left : left;
  return { position: side === "right" ? fromLeft : max - fromLeft, max };
}
function scrollEdges(area, side) {
  const { position: position2, max } = forwardScroll(area, side);
  return { start: position2 <= 0.5, end: position2 >= max - 1 };
}
function scrollForward(area, side, delta) {
  if (isVertical2(side)) {
    area.scrollTop += side === "bottom" ? delta : -delta;
  } else {
    const physical = side === "right" ? delta : -delta;
    area.scrollLeft += isRTL(area) ? -physical : physical;
  }
}
var isVertical2, towardEdge;
var init_sheet_axis = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-axis.js"() {
    init_env();
    init_sides();
    isVertical2 = (side) => side === "bottom" || side === "top";
    towardEdge = (side) => side === "bottom" || side === "right" ? 1 : -1;
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-driver.js
function startAt(animation, startTime) {
  if (startTime > performance.now()) {
    animation.pause();
  } else {
    animation.startTime = startTime;
  }
}
function afterFirstFrame(view2, start) {
  view2.requestAnimationFrame(() => view2.requestAnimationFrame(start));
}
function closedExtentFor(side) {
  return side === "bottom" ? -toolbarBleed : -32;
}
function sampleTranslate(motion, translate) {
  const frames = [];
  for (let elapsed = 0; elapsed < motion.duration; elapsed += 1e3 / 60) {
    frames.push(translate(motion.extentAt(elapsed)));
  }
  frames.push(translate(motion.extentAt(motion.duration)));
  return frames;
}
function reducedMotionSettle(from, to, isFade) {
  const duration = isFade ? reducedFade : reducedSettle;
  const ease = (t) => 1 - (1 - t) ** 3;
  return {
    duration,
    easing: "cubic-bezier(0.33, 1, 0.68, 1)",
    extentAt: (elapsed) => from + (to - from) * ease(Math.min(1, Math.max(0, elapsed / duration)))
  };
}
function setStyles(el, styles) {
  const restores2 = Object.entries(styles).map(
    ([name, value]) => setStyle(el, name, value)
  );
  return () => restores2.forEach((restore) => restore());
}
var openHold, toolbarBleed, reducedSettle, reducedFade;
var init_sheet_driver = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-driver.js"() {
    init_style();
    openHold = 1e3;
    toolbarBleed = 120;
    reducedSettle = 200;
    reducedFade = 150;
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/curves.js
function dimAmount(extent, snapExtents2, largestUndimmedIndex = -1) {
  const lower = largestUndimmedIndex < 0 ? 0 : snapExtents2[largestUndimmedIndex];
  const upper = largestUndimmedIndex < 0 ? snapExtents2[0] : snapExtents2[largestUndimmedIndex + 1];
  if (upper === void 0 || upper <= lower) {
    return extent > lower ? 1 : 0;
  }
  return clamp01((extent - lower) / (upper - lower));
}
function expandAmount(extent, snapExtents2) {
  const largest = snapExtents2[snapExtents2.length - 1];
  const lower = snapExtents2.length > 1 ? snapExtents2[snapExtents2.length - 2] : 0;
  if (largest <= lower) {
    return extent >= largest ? 1 : 0;
  }
  return clamp01((extent - lower) / (largest - lower));
}
function progressAmount(extent, snapExtents2) {
  const largest = snapExtents2[snapExtents2.length - 1];
  return largest > 0 ? clamp01(extent / largest) : 0;
}
var clamp01;
var init_curves = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/curves.js"() {
    clamp01 = (value) => Math.max(0, Math.min(1, value));
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-effects.js
function registerVariables(doc) {
  const css2 = doc.defaultView?.CSS;
  if (registered2.has(doc) || !css2?.registerProperty) {
    return;
  }
  registered2.add(doc);
  for (const name of variables) {
    try {
      css2.registerProperty({
        name,
        syntax: "<number>",
        inherits: false,
        initialValue: "0"
      });
    } catch {
    }
  }
}
function prepareVariables() {
  if (typeof document !== "undefined" && !registered2.has(document)) {
    ahead(() => registerVariables(document));
  }
}
function createSheetEffects(targets) {
  registerVariables(targets.sheet.ownerDocument);
  let snapExtents2 = [1];
  let undimmedIndex = -1;
  let running = [];
  const seeking = /* @__PURE__ */ new Map();
  const values = { dim: 0, progress: 0, expand: 0 };
  let dimHold;
  function configure(next2) {
    snapExtents2 = next2.snapExtents.length ? next2.snapExtents : [1];
    undimmedIndex = next2.undimmedIndex;
  }
  function compute(extent, into = values) {
    into.dim = round2(dimAmount(extent, snapExtents2, undimmedIndex));
    into.progress = round2(progressAmount(extent, snapExtents2));
    into.expand = round2(expandAmount(extent, snapExtents2));
    return into;
  }
  let destroyed = false;
  function apply(extent, { rest = false } = {}) {
    if (destroyed) {
      return;
    }
    stopRunning();
    compute(extent);
    writeDim(values.dim);
    writeVariables(targets.sheet, values);
    writeStack(values.progress);
    for (const outlet of targets.outlets()) {
      writeVariables(outlet.el, values);
      if (outlet.keyframes) {
        seekOutlet(outlet, values.expand, rest);
      }
    }
    if (rest) {
      targets.themeColor?.(values.dim);
    }
  }
  function writeDim(dim) {
    const backdrop = targets.backdrop();
    if (backdrop) {
      backdrop.style.opacity = String(dim);
    }
    const hold2 = holdDim();
    if (hold2) {
      hold2.currentTime = dim * 1e3;
    }
  }
  function holdDim() {
    if (!targets.dimmed || dimHold) {
      return dimHold;
    }
    dimHold = targets.dimmed.animate(
      { opacity: [0, 1] },
      { ...backdropDim, duration: 1e3, fill: "both" }
    );
    dimHold.pause();
    dimHold.currentTime = 0;
    return dimHold;
  }
  function writeStack(progress) {
    const ancestors = targets.ancestors();
    for (let depth = 0; depth < ancestors.length; depth++) {
      ancestors[depth].style.setProperty(
        "--drawer-stack",
        String(depth + progress)
      );
    }
  }
  function writeVariables(el, { dim, progress, expand }) {
    el.style.setProperty("--drawer-progress", String(progress));
    el.style.setProperty("--drawer-dim", String(dim));
    el.style.setProperty("--drawer-expand", String(expand));
  }
  function seekOutlet(outlet, amount, rest) {
    let animation = seeking.get(outlet.el);
    if (!animation) {
      animation = outlet.el.animate(asKeyframes(outlet.keyframes), {
        duration: 1e3,
        fill: "both"
      });
      animation.pause();
      seeking.set(outlet.el, animation);
    }
    animation.currentTime = amount * 1e3;
    if (!rest) {
      return;
    }
    animation.commitStyles?.();
    animation.cancel();
    seeking.delete(outlet.el);
  }
  function play(motion) {
    if (destroyed) {
      return;
    }
    stopRunning();
    stopSeeking();
    if (!supportsLinear()) {
      return apply(
        motion.type === "settle" ? motion.extentAt(motion.duration) : 0,
        { rest: true }
      );
    }
    const samples = sampleCurves(motion);
    holdDim();
    const timing = motion.type === "settle" ? { duration: Math.max(1, motion.duration), fill: "both" } : { timeline: motion.timeline, fill: "both" };
    const animate = (el, keyframes, curve, pseudo) => {
      const animation = el.animate(keyframes, {
        ...timing,
        ...pseudo,
        easing: easing(curve)
      });
      if (motion.type === "settle") {
        startAt(animation, motion.startTime);
      }
      running.push(animation);
    };
    const backdrop = targets.backdrop();
    if (backdrop) {
      animate(backdrop, { opacity: [0, 1] }, samples.dim);
    }
    if (targets.dimmed) {
      animate(targets.dimmed, { opacity: [0, 1] }, samples.dim, backdropDim);
    }
    animateVariables(targets.sheet, samples, animate);
    targets.ancestors().forEach(
      (el, depth) => animate(el, { "--drawer-stack": [depth, depth + 1] }, samples.progress)
    );
    for (const outlet of targets.outlets()) {
      animateVariables(outlet.el, samples, animate);
      if (outlet.keyframes) {
        animate(outlet.el, asKeyframes(outlet.keyframes), samples.expand);
      }
    }
    if (motion.type !== "settle") {
      return;
    }
    const end = motion.extentAt(motion.duration);
    writeRest(end);
    const batch = running;
    if (batch[0]) {
      batch[0].onfinish = () => running === batch && stopRunning();
    }
  }
  function animateVariables(el, samples, animate) {
    animate(el, { "--drawer-progress": [0, 1] }, samples.progress);
    animate(el, { "--drawer-dim": [0, 1] }, samples.dim);
    animate(el, { "--drawer-expand": [0, 1] }, samples.expand);
  }
  function writeRest(extent) {
    const end = compute(extent, { dim: 0, progress: 0, expand: 0 });
    writeDim(end.dim);
    writeVariables(targets.sheet, end);
    writeStack(end.progress);
    for (const outlet of targets.outlets()) {
      writeVariables(outlet.el, end);
      if (!outlet.keyframes) {
        continue;
      }
      for (const [property, frames] of Object.entries(outlet.keyframes)) {
        const value = frames[end.expand >= 0.5 ? frames.length - 1 : 0];
        outlet.el.style.setProperty(cssName(property), String(value));
      }
    }
    targets.themeColor?.(end.dim);
  }
  function sampleCurves(motion) {
    const curves = {
      dim: [],
      progress: [],
      expand: []
    };
    const point = { dim: 0, progress: 0, expand: 0 };
    const count2 = motion.type === "settle" ? Math.max(2, Math.ceil(motion.duration / sampleStep) + 1) : 61;
    for (let index = 0; index < count2; index++) {
      const at = index / (count2 - 1);
      const extent = motion.type === "settle" ? motion.extentAt(Math.min(motion.duration, index * sampleStep)) : motion.extentAt(at);
      compute(extent, point);
      curves.dim.push(point.dim);
      curves.progress.push(point.progress);
      curves.expand.push(point.expand);
    }
    return curves;
  }
  function sync(startTime) {
    for (const animation of running) {
      animation.startTime = startTime;
    }
  }
  function stopRunning() {
    if (!running.length) {
      return;
    }
    for (const animation of running) {
      animation.cancel();
    }
    running = [];
  }
  function stopSeeking() {
    for (const animation of seeking.values()) {
      animation.cancel();
    }
    seeking.clear();
  }
  function destroy() {
    destroyed = true;
    stopRunning();
    stopSeeking();
    targets.backdrop()?.style.removeProperty("opacity");
    dimHold?.cancel();
    for (const name of variables.slice(0, 3)) {
      targets.sheet.style.removeProperty(name);
    }
    for (const outlet of targets.outlets()) {
      for (const name of variables.slice(0, 3)) {
        outlet.el.style.removeProperty(name);
      }
      for (const property of Object.keys(outlet.keyframes ?? {})) {
        outlet.el.style.removeProperty(cssName(property));
      }
    }
  }
  return {
    configure,
    compute,
    apply,
    play,
    sync,
    follow: play,
    stop: stopRunning,
    destroy
  };
}
function easing(curve) {
  return `linear(${curve.map(round2).join(", ")})`;
}
function cssName(property) {
  return property.startsWith("--") ? property : property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
var sampleStep, variables, registered2, supportsLinear, round2, backdropDim, asKeyframes;
var init_sheet_effects = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-effects.js"() {
    init_curves();
    init_env();
    init_style();
    init_sheet_driver();
    sampleStep = 1e3 / 60;
    variables = [
      "--drawer-progress",
      "--drawer-dim",
      "--drawer-expand",
      "--drawer-stack"
    ];
    registered2 = /* @__PURE__ */ new WeakSet();
    supportsLinear = () => cssSupports("animation-timing-function", "linear(0, 1)");
    round2 = (value) => Math.round(value * 1e4) / 1e4;
    backdropDim = { pseudoElement: "::backdrop" };
    asKeyframes = (keyframes) => keyframes;
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/velocity.js
function leastSquaresVelocity(times, positions, start = 0, end = times.length) {
  const count2 = end - start;
  if (count2 < 2) {
    return 0;
  }
  const newest = times[end - 1];
  if (count2 < 4) {
    return linearSlope(times, positions, start, end);
  }
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
  let x0 = 0, x1 = 0, x2 = 0;
  for (let index = start; index < end; index++) {
    const t = times[index] - newest;
    const x = positions[index];
    const t2 = t * t;
    s0 += 1;
    s1 += t;
    s2 += t2;
    s3 += t2 * t;
    s4 += t2 * t2;
    x0 += x;
    x1 += x * t;
    x2 += x * t2;
  }
  const determinant = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
  if (Math.abs(determinant) < 1e-9) {
    return linearSlope(times, positions, start, end);
  }
  const numerator = s0 * (x1 * s4 - s3 * x2) - x0 * (s1 * s4 - s3 * s2) + s2 * (s1 * x2 - x1 * s2);
  return numerator / determinant;
}
function linearSlope(times, positions, start, end) {
  let meanTime = 0, meanPosition = 0;
  const count2 = end - start;
  for (let index = start; index < end; index++) {
    meanTime += times[index] / count2;
    meanPosition += positions[index] / count2;
  }
  let covariance = 0, variance = 0;
  for (let index = start; index < end; index++) {
    const dt = times[index] - meanTime;
    covariance += dt * (positions[index] - meanPosition);
    variance += dt * dt;
  }
  return variance > 0 ? covariance / variance : 0;
}
function createVelocityTracker(options = {}) {
  const { horizon, staleAfter, maxSpeed, capacity } = {
    ...defaults,
    ...options
  };
  const times = new Float64Array(capacity);
  const positions = new Float64Array(capacity);
  const windowTimes = new Float64Array(capacity);
  const windowPositions = new Float64Array(capacity);
  let count2 = 0;
  let newestIndex = -1;
  function add(time, position2) {
    if (count2 > 0 && time <= times[newestIndex]) {
      return;
    }
    newestIndex = (newestIndex + 1) % capacity;
    times[newestIndex] = time;
    positions[newestIndex] = position2;
    count2 = Math.min(count2 + 1, capacity);
  }
  function velocity(now) {
    if (count2 < 2) {
      return 0;
    }
    const newest = times[newestIndex];
    if (now - newest > staleAfter) {
      return 0;
    }
    let windowCount = 0;
    for (let age = count2 - 1; age >= 0; age--) {
      const index = (newestIndex - age + capacity) % capacity;
      if (newest - times[index] > horizon) {
        continue;
      }
      windowTimes[windowCount] = times[index];
      windowPositions[windowCount] = positions[index];
      windowCount++;
    }
    const fitted = leastSquaresVelocity(
      windowTimes,
      windowPositions,
      0,
      windowCount
    );
    return Math.max(-maxSpeed, Math.min(maxSpeed, fitted));
  }
  function reset() {
    count2 = 0;
    newestIndex = -1;
  }
  return { add, velocity, reset };
}
var defaults;
var init_velocity = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/velocity.js"() {
    defaults = {
      /** How far back samples count, in ms before the newest. Defaults to 70. */
      horizon: 70,
      /** How old the newest sample can be, in ms, before the pointer counts as stopped and reads 0. Defaults to 40. */
      staleAfter: 40,
      /** The fastest the tracker reads, in px/ms either way. Defaults to 8. */
      maxSpeed: 8,
      /** How many samples it keeps. Defaults to 20, enough for the horizon at 240 Hz. */
      capacity: 20
    };
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/drag-and-drop/pointer.js
function swallowNextClick(doc, untilRelease = false, pointerId, spared = []) {
  const view2 = doc.defaultView ?? window;
  const ours = (event) => pointerId === void 0 || !("pointerId" in event) || event.pointerId === pointerId;
  const swallow = (event) => {
    if (!ours(event)) {
      return;
    }
    if (!spared.some((el) => el.contains(event.target))) {
      event.preventDefault();
      event.stopPropagation();
    }
    doc.removeEventListener("click", swallow, true);
    doc.removeEventListener("auxclick", swallow, true);
  };
  const forget = () => {
    doc.removeEventListener("click", swallow, true);
    doc.removeEventListener("auxclick", swallow, true);
    doc.removeEventListener("pointerdown", press2, true);
    doc.removeEventListener("pointerup", release4, true);
    doc.removeEventListener("pointercancel", release4, true);
  };
  const press2 = (event) => ours(event) && forget();
  const release4 = (event) => ours(event) && view2.setTimeout(forget);
  doc.addEventListener("click", swallow, true);
  doc.addEventListener("auxclick", swallow, true);
  doc.addEventListener("pointerdown", press2, true);
  if (!untilRelease) {
    return view2.setTimeout(forget);
  }
  doc.addEventListener("pointerup", release4, true);
  doc.addEventListener("pointercancel", release4, true);
}
var followed, isDragPress;
var init_pointer = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/drag-and-drop/pointer.js"() {
    followed = /* @__PURE__ */ new WeakSet();
    isDragPress = (event) => followed.has(event);
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-pointer.js
function createPointerDriver(options) {
  const { sheet } = options;
  const doc = sheet.ownerDocument;
  const view2 = doc.defaultView ?? window;
  let state = initialState(0, -1);
  let shown = 0;
  let pendingExtent = null;
  let pendingScroll = 0;
  let frame = 0;
  let animation = null;
  let fade = null;
  let closing = null;
  let coast = null;
  let area = null;
  let touch2 = null;
  let pointerId = null;
  let dragging = false;
  let mouseDragged = false;
  let press2 = null;
  let targetId = null;
  let caught = null;
  const point = { x: 0, y: 0 };
  const tracker = createVelocityTracker({
    horizon: options.config().physics.velocityHorizon
  });
  const offs = [
    on(doc, "touchstart", onTouchStart, { capture: true, passive: true }),
    on(doc, "touchmove", onTouchMove, { capture: true, passive: false }),
    on(doc, "touchend", onTouchEnd, { capture: true, passive: true }),
    on(doc, "touchcancel", onTouchEnd, { capture: true, passive: true }),
    on(sheet, "pointerdown", onPointerDown)
  ];
  let destroyed = false;
  function writeTranslate(extent) {
    if (destroyed) {
      return;
    }
    sheet.style.translate = translateValue(
      options.side(),
      options.size() - extent
    );
    shown = extent;
  }
  function dispatch(event, source) {
    if (destroyed) {
      return;
    }
    const result = next(state, event, options.config());
    state = result.state;
    const time = "time" in event ? event.time : performance.now();
    for (const effect of result.effects) {
      run(effect, time, source);
    }
    const isDragging = state.phase === "dragging";
    if (isDragging === dragging) {
      return;
    }
    dragging = isDragging;
    options.onDragChange(dragging);
  }
  function run(effect, time, source) {
    switch (effect.type) {
      case "move":
        if (animation) {
          stopAnimation();
          writeTranslate(effect.extent);
          options.onFrame(effect.extent);
        } else {
          pendingExtent = effect.extent;
          schedule();
        }
        return;
      case "settle":
        return startSettle(effect, time);
      case "scroll":
        pendingScroll += effect.delta;
        return schedule();
      case "fling-scroll":
        if (area) {
          coast = {
            velocity: effect.velocity,
            startTime: time,
            startScroll: 0,
            area
          };
        }
        return schedule();
      case "snap":
        targetId = effect.id;
        return options.onSnap(effect.id, effect.reason, source);
      case "dismiss":
        if (effect.reason !== "swipe") {
          return;
        }
        closing = "swipe";
        return options.onDismiss(source);
      case "attempt-dismiss":
        return options.onDismissAttempt(source);
    }
  }
  function startSettle(effect, startTime) {
    stopAnimation();
    pendingExtent = null;
    const closed2 = options.closedExtent();
    const from = effect.from <= 0 ? closed2 : effect.from;
    const to = effect.to <= 0 ? closed2 : effect.to;
    const isFade = options.reducedMotion() && (from === closed2 || to === closed2);
    const motion = options.reducedMotion() ? reducedMotionSettle(from, to, isFade) : springMotion(from, to, effect);
    writeTranslate(isFade ? Math.max(from, to) : to);
    if (Math.abs(to - from) < 0.5 && effect.velocity === 0 || motion.duration === 0) {
      return finishSettle();
    }
    const size = options.size();
    const side = options.side();
    animation = isFade ? sheet.animate(
      { opacity: from === closed2 ? [0, 1] : [1, 0] },
      { duration: motion.duration, fill: "both" }
    ) : Math.abs(to - from) < 1 || !supportsLinear() ? sheet.animate(
      {
        translate: sampleTranslate(
          motion,
          (extent) => translateValue(side, size - extent)
        )
      },
      { duration: motion.duration, fill: "backwards" }
    ) : sheet.animate(
      {
        translate: [
          translateValue(side, size - from),
          translateValue(side, size - to)
        ]
      },
      {
        duration: motion.duration,
        easing: motion.easing,
        fill: "backwards"
      }
    );
    if (isFade) {
      fade = animation;
    }
    const running = animation;
    animation.onfinish = () => {
      if (animation === running) {
        finishSettle();
      }
    };
    startAt(animation, startTime);
    options.onMotion({
      type: "settle",
      extentAt: motion.extentAt,
      startTime,
      duration: motion.duration
    });
  }
  function springMotion(from, to, effect) {
    const solver = solveSpring(
      effect.response,
      effect.dampingRatio,
      from - to,
      effect.velocity
    );
    const duration = settleTime(solver);
    return {
      duration,
      easing: springLinearEasing(solver, from, to, duration),
      extentAt: (elapsed) => to + solver.position(elapsed)
    };
  }
  function stopAnimation() {
    animation?.cancel();
    animation = null;
    if (fade) {
      fade.cancel();
      fade = null;
    }
  }
  function finishSettle() {
    stopAnimation();
    dispatch({ type: "settled" });
    if (state.phase !== "idle") {
      return;
    }
    if (state.restingIndex < 0) {
      closing = null;
      targetId = null;
      writeTranslate(options.closedExtent());
      return options.onRest(null);
    }
    targetId = options.config().snapPoints[state.restingIndex].id;
    options.onRest(targetId);
  }
  function schedule() {
    frame ||= view2.requestAnimationFrame(flush);
  }
  function flush(now) {
    frame = 0;
    if (pendingScroll && area) {
      scrollForward(area, options.side(), pendingScroll);
      pendingScroll = 0;
    }
    if (coast) {
      stepCoast(now);
    }
    if (pendingExtent === null) {
      return;
    }
    writeTranslate(pendingExtent);
    pendingExtent = null;
    options.onFrame(shown);
  }
  function stepCoast(now) {
    if (!coast) {
      return;
    }
    const elapsed = Math.max(0, now - coast.startTime);
    const travelled = coast.velocity * (contentDecelerationRate ** elapsed - 1) / Math.log(contentDecelerationRate);
    scrollForward(coast.area, options.side(), travelled - coast.startScroll);
    coast.startScroll = travelled;
    if (Math.abs(coast.velocity * contentDecelerationRate ** elapsed) < 0.01) {
      coast = null;
    } else {
      schedule();
    }
  }
  function isIgnored(target) {
    return target instanceof Element && target.closest(ignoredTargets) !== null;
  }
  function scroll(target) {
    const context2 = scrollContext(target, sheet, options.side());
    area = context2?.area ?? null;
    return context2 && { atStart: context2.atStart, atEnd: context2.atEnd };
  }
  function onTouchStart(event) {
    const taken = press2 !== null && isDragPress(press2);
    press2 = null;
    if (touch2 || event.touches.length > 1 || closing || fade || taken) {
      return;
    }
    if (!options.owns(event.target) || isIgnored(event.target)) {
      return;
    }
    const first = event.changedTouches[0];
    touch2 = {
      id: first.identifier,
      originX: first.clientX,
      originY: first.clientY
    };
    coast = null;
    tracker.reset();
    axisPoint(options.side(), first.clientX, first.clientY, point);
    tracker.add(event.timeStamp, point.y);
    dispatch(
      {
        type: "down",
        time: event.timeStamp,
        x: point.x,
        y: point.y,
        pointer: "touch"
      },
      event
    );
  }
  function onTouchMove(event) {
    const current = findTouch(event.changedTouches);
    if (!current) {
      return;
    }
    axisPoint(options.side(), current.clientX, current.clientY, point);
    tracker.add(event.timeStamp, point.y);
    const wasDragging = state.phase === "dragging";
    const context2 = scroll(event.target);
    dispatch(
      {
        type: "move",
        time: event.timeStamp,
        x: point.x,
        y: point.y,
        scroll: context2
      },
      event
    );
    if (state.phase === "pending") {
      return claimEarly(event, current, context2);
    }
    if (state.phase !== "dragging") {
      return;
    }
    if (event.cancelable) {
      event.preventDefault();
    } else if (!wasDragging && area) {
      area.style.overscrollBehavior = "none";
    }
  }
  function claimEarly(event, current, context2) {
    if (!event.cancelable || !touch2) {
      return;
    }
    const origin = axisPoint(options.side(), touch2.originX, touch2.originY, {
      x: 0,
      y: 0
    });
    if (Math.abs(point.y - origin.y) < Math.abs(point.x - origin.x)) {
      return;
    }
    const largest = options.config().snapPoints.at(-1)?.extent ?? 0;
    const owner2 = context2 ? handoff({
      towardMore: point.y < origin.y,
      scrollAtStart: context2.atStart,
      atLargest: shown >= largest - 0.5,
      expandOnScroll: options.config().expandOnScroll
    }) : "sheet";
    if (owner2 === "sheet") {
      event.preventDefault();
    }
  }
  function onTouchEnd(event) {
    if (!findTouch(event.changedTouches)) {
      return;
    }
    touch2 = null;
    if (area) {
      area.style.removeProperty("overscroll-behavior");
    }
    const velocity = event.type === "touchcancel" ? 0 : tracker.velocity(event.timeStamp);
    dispatch({ type: "up", time: event.timeStamp, velocity }, event);
  }
  function findTouch(touches) {
    if (!touch2) {
      return null;
    }
    for (let index = 0; index < touches.length; index++) {
      if (touches[index].identifier === touch2.id) {
        return touches[index];
      }
    }
    return null;
  }
  function onPointerDown(event) {
    press2 = event;
    if (event.pointerType === "touch" || event.button !== 0 || pointerId !== null || closing || fade) {
      return;
    }
    const target = event.target;
    if (!options.owns(target) || isIgnored(target) || !(target instanceof Element) || !options.canMouseDrag(target)) {
      return;
    }
    pointerId = event.pointerId;
    mouseDragged = false;
    caught = state.phase === "settling" && state.targetIndex >= 0 ? targetId : null;
    coast = null;
    tracker.reset();
    axisPoint(options.side(), event.clientX, event.clientY, point);
    tracker.add(event.timeStamp, point.y);
    offPointer = [
      on(doc, "pointermove", onPointerMove, { capture: true }),
      on(doc, "pointerup", onPointerUp, { capture: true }),
      on(doc, "pointercancel", onPointerUp, { capture: true })
    ];
    const pointer = event.pointerType === "pen" ? "pen" : "mouse";
    dispatch(
      { type: "down", time: event.timeStamp, x: point.x, y: point.y, pointer },
      event
    );
  }
  let offPointer = [];
  function onPointerMove(event) {
    if (event.pointerId !== pointerId) {
      return;
    }
    if (press2 && isDragPress(press2)) {
      return release4(event, 0, caught);
    }
    const coalesced = event.getCoalescedEvents?.();
    for (const sample of coalesced?.length ? coalesced : [event]) {
      tracker.add(
        sample.timeStamp,
        axisPoint(options.side(), sample.clientX, sample.clientY, point).y
      );
    }
    axisPoint(options.side(), event.clientX, event.clientY, point);
    dispatch(
      {
        type: "move",
        time: event.timeStamp,
        x: point.x,
        y: point.y,
        scroll: scroll(event.target)
      },
      event
    );
    if (state.phase !== "dragging" || mouseDragged) {
      return;
    }
    mouseDragged = true;
    doc.getSelection()?.removeAllRanges();
    sheet.style.userSelect = "none";
    try {
      sheet.setPointerCapture(event.pointerId);
    } catch {
    }
  }
  function onPointerUp(event) {
    if (event.pointerId !== pointerId) {
      return;
    }
    if (press2 && isDragPress(press2)) {
      return release4(event, 0, caught);
    }
    release4(
      event,
      event.type === "pointercancel" ? 0 : tracker.velocity(event.timeStamp)
    );
  }
  function release4(event, velocity, resume = null) {
    pointerId = null;
    press2 = null;
    offPointer.forEach((off) => off());
    offPointer = [];
    sheet.style.removeProperty("user-select");
    const time = event.timeStamp;
    const index = options.config().snapPoints.findIndex((point2) => point2.id === resume);
    if (resume !== null && index >= 0) {
      state = initialState(state.extent, index);
      dispatch({ type: "snap-to", time, id: resume, reason: "imperative" });
    } else {
      dispatch({ type: "up", time, velocity }, event);
    }
    if (mouseDragged) {
      swallowNextClick(doc);
    }
  }
  const resizing = () => {
    const size = isVertical2(options.side()) ? /height|block-size/ : /width|inline-size/;
    return !!sheet.getAnimations?.().some(
      (animation2) => "transitionProperty" in animation2 && size.test(animation2.transitionProperty)
    );
  };
  return {
    open(id, animate) {
      closing = null;
      targetId = id;
      stopAnimation();
      const index = options.config().snapPoints.findIndex((point2) => point2.id === id);
      if (!animate && index >= 0) {
        state = initialState(options.config().snapPoints[index].extent, index);
        writeTranslate(state.extent);
        return options.onRest(id);
      }
      state = initialState(0, -1);
      writeTranslate(options.closedExtent());
      dispatch({
        type: "snap-to",
        time: performance.now() + openHold,
        id,
        reason: "imperative"
      });
      const opening = animation;
      if (!opening) {
        return;
      }
      afterFirstFrame(view2, (frameTime) => {
        if (animation !== opening || state.phase !== "settling") {
          return;
        }
        opening.startTime = frameTime;
        state = { ...state, startTime: frameTime };
        options.onMotionStart(frameTime);
      });
    },
    close() {
      const wasClosing = closing;
      closing = "close";
      if (!wasClosing) {
        dispatch({ type: "close", time: performance.now() });
      }
    },
    snapTo(id, reason) {
      if (closing === "close") {
        return;
      }
      closing = null;
      dispatch({ type: "snap-to", time: performance.now(), id, reason });
      if (state.phase === "settling") {
        targetId = options.config().snapPoints[state.targetIndex]?.id ?? targetId;
      }
    },
    nudge() {
      if (!closing && !options.reducedMotion()) {
        dispatch({ type: "nudge", time: performance.now() });
      }
    },
    relayout(immediate, fallback) {
      const points = options.config().snapPoints;
      if (closing || targetId === null || state.phase === "dragging" || state.phase === "pending") {
        return writeTranslate(shown);
      }
      const kept = points.findIndex((point2) => point2.id === targetId);
      const wanted = points.findIndex((point2) => point2.id === fallback);
      const index = kept >= 0 ? kept : wanted >= 0 ? wanted : nearestIndex(
        points.map((point2) => point2.extent),
        shown
      );
      const { id, extent } = points[index];
      if (state.phase === "idle") {
        const from = Math.min(shown, options.size());
        state = initialState(from, kept);
        if (immediate || resizing() || Math.abs(extent - from) < 0.5) {
          state = initialState(extent, index);
          writeTranslate(extent);
          if (!immediate && id === targetId) {
            options.onFrame(extent);
            return;
          }
          if (id !== targetId) {
            run(
              { type: "snap", id, reason: "content-resize" },
              performance.now()
            );
          }
          return options.onRest(id);
        }
      }
      dispatch({
        type: "snap-to",
        time: performance.now(),
        id,
        reason: "content-resize"
      });
    },
    target: () => closing ? null : targetId,
    isMoving: () => state.phase !== "idle",
    destroy() {
      destroyed = true;
      stopAnimation();
      if (frame) {
        view2.cancelAnimationFrame(frame);
      }
      offs.forEach((off) => off());
      offPointer.forEach((off) => off());
      if (dragging) {
        options.onDragChange(false);
      }
      for (const property of ["translate", "user-select", "opacity"]) {
        sheet.style.removeProperty(property);
      }
    }
  };
}
var contentDecelerationRate, ignoredTargets;
var init_sheet_pointer = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-pointer.js"() {
    init_handoff();
    init_machine();
    init_projection();
    init_spring();
    init_velocity();
    init_events();
    init_pointer();
    init_sheet_axis();
    init_sheet_driver();
    init_sheet_effects();
    contentDecelerationRate = 0.998;
    ignoredTargets = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-drawer-no-drag]';
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/wheel-rest.js
function createWheelRest(wait) {
  let wheelAt = -Infinity;
  let held5 = false;
  return {
    /** Hears a wheel event, and says whether it scrolls along the scroller's axis. */
    wheel(event, vertical) {
      const shifted = event.shiftKey && !event.deltaX;
      const sideways = shifted ? event.deltaY : event.deltaX;
      const down = shifted ? 0 : event.deltaY;
      if (!(vertical ? down : sideways)) {
        return false;
      }
      wheelAt = performance.now();
      return true;
    },
    /** Whether a rest now comes while the wheel still turns, and so waits. */
    holds() {
      held5 = performance.now() - wheelAt < wait;
      return held5;
    },
    /** Whether the last rest waited, so the scroll rests on a timer, not at `scrollend`. */
    held: () => held5
  };
}
var init_wheel_rest = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/wheel-rest.js"() {
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-scroll-snap.js
function createScrollSnapDriver(options) {
  const { sheet, host } = options;
  const doc = sheet.ownerDocument;
  const view2 = doc.defaultView ?? window;
  let state = initialState(0, -1);
  let extentAtTop = 0;
  let markers = [];
  let flip = null;
  let closedHold = null;
  let touching = false;
  let scrolledByGesture = false;
  let gesture = false;
  let gestureTimer = 0;
  const wheelRest = createWheelRest(restTimeout);
  let restMissed = false;
  let dragging = false;
  let closing = null;
  let stopScroll;
  let restTimer = 0;
  let frame = 0;
  let targetId = null;
  const scrollAreas = /* @__PURE__ */ new Map();
  const restoreChaining = /* @__PURE__ */ new Map();
  let caught = null;
  const restoreHost = setStyles(host, {
    inset: `0 0 calc(var(--keyboard-inset, 0px) - ${toolbarBleed}px) 0`,
    display: "block",
    "overflow-y": "scroll",
    "overflow-x": "hidden",
    "scroll-snap-type": "y mandatory",
    "scrollbar-width": "none",
    "overscroll-behavior": "contain",
    "pointer-events": "auto"
  });
  const restoreSheet = setStyles(sheet, {
    position: "absolute",
    left: "0",
    right: "0"
  });
  const supportsScrollEnd = "onscrollend" in host;
  const Timeline = view2.ScrollTimeline;
  const offs = [
    on(host, "scroll", onScroll, { passive: true }),
    ...supportsScrollEnd ? [on(host, "scrollend", onRest2)] : [],
    on(
      host,
      "touchstart",
      () => {
        touching = true;
        restMissed = false;
        if (flip && !closing) {
          catchFlip();
        }
      },
      { passive: true }
    ),
    on(host, "touchend", onTouchEnd, { passive: true }),
    on(host, "touchcancel", onTouchEnd, { passive: true }),
    on(host, "touchmove", onGesture, { passive: true }),
    on(host, "wheel", onWheel, { passive: true })
  ];
  const hiddenBelow = isIOS() ? 1 : toolbarBleed + 1;
  const visibility = new IntersectionObserver(onVisibility, {
    root: host,
    rootMargin: `0px 0px -${hiddenBelow}px 0px`,
    threshold: 0
  });
  visibility.observe(sheet);
  const container = () => options.config().dimension;
  const largestExtent2 = () => options.config().snapPoints.at(-1)?.extent ?? 0;
  const maxScroll = () => largestExtent2() + overscrollRoom - extentAtTop;
  const scrollExtent = () => Math.min(host.scrollTop + extentAtTop, largestExtent2());
  function layout() {
    const config = options.config();
    extentAtTop = config.dismissible ? -toolbarBleed : config.snapPoints[0].extent;
    sheet.style.top = `${container() - extentAtTop}px`;
    for (const marker2 of markers) {
      marker2.remove();
    }
    const extents = config.snapPoints.map((point) => point.extent);
    const targets = config.dismissible ? [extentAtTop, ...extents] : extents;
    markers = targets.map((extent) => marker(extent - extentAtTop, "start"));
    markers.push(marker(maxScroll() + host.clientHeight - 1, "none"));
    host.append(...markers);
    for (const area of scrollAreas.keys()) {
      if (!sheet.contains(area)) {
        scrollAreas.delete(area);
        restoreChaining.delete(area);
      }
    }
    for (const area of findScrollAreas(sheet)) {
      if (!scrollAreas.has(area)) {
        scrollAreas.set(area, [
          area.style.getPropertyValue("overflow-y"),
          area.style.getPropertyPriority("overflow-y")
        ]);
      }
      if (!restoreChaining.has(area) && !inNestedLayer(area, sheet)) {
        restoreChaining.set(area, setStyle(area, "overscroll-behavior", "auto"));
      }
    }
  }
  function marker(top, align) {
    const el = doc.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = `position:absolute;left:0;width:1px;height:1px;top:${top}px;scroll-snap-align:${align};pointer-events:none`;
    return el;
  }
  function onScroll() {
    if (flip || closing) {
      return;
    }
    if (touching || gesture) {
      scrolledByGesture = true;
    }
    if (caught && touching && Math.abs(host.scrollTop - caught.offsetTop) > 1) {
      releaseCatch();
    }
    if (touching && !dragging) {
      setDragging(true);
    }
    if (!Timeline) {
      frame ||= view2.requestAnimationFrame(followScroll);
    }
    view2.clearTimeout(restTimer);
    if ((!supportsScrollEnd || wheelRest.held()) && !touching) {
      restTimer = view2.setTimeout(onRest2, restTimeout);
    }
  }
  function onWheel(event) {
    if (wheelRest.wheel(event, true)) {
      onGesture();
    }
  }
  function onGesture() {
    gesture = true;
    view2.clearTimeout(gestureTimer);
    if (!touching) {
      gestureTimer = view2.setTimeout(() => gesture = false, restTimeout);
    }
  }
  function followScroll() {
    frame = 0;
    options.onFrame(scrollExtent());
  }
  function onTouchEnd() {
    touching = false;
    if (gesture) {
      onGesture();
    }
    setDragging(false);
    if (caught) {
      releaseCatch();
      const points = options.config().snapPoints;
      const index = nearestIndex(
        points.map((point) => point.extent),
        scrollExtent()
      );
      return moveTo(points[index].id, "swipe");
    }
    if (!options.config().dismissible && host.scrollTop < -2) {
      options.onDismissAttempt();
    }
    if (restMissed || !supportsScrollEnd) {
      restTimer = view2.setTimeout(onRest2, restTimeout);
    }
    restMissed = false;
  }
  function setDragging(value) {
    if (dragging === value) {
      return;
    }
    dragging = value;
    options.onDragChange(value);
  }
  function onRest2() {
    if (touching) {
      restMissed = true;
      return;
    }
    if (flip || closing) {
      return;
    }
    if (wheelRest.holds()) {
      view2.clearTimeout(restTimer);
      restTimer = view2.setTimeout(onRest2, restTimeout);
      return;
    }
    const config = options.config();
    const resting = config.snapPoints.find((point) => point.id === targetId);
    if (!scrolledByGesture && resting && scrollExtent() < config.snapPoints[0].extent - 1) {
      return animateTo(
        resting.extent,
        scrollExtent(),
        performance.now(),
        () => settle(resting.id)
      );
    }
    if (config.dismissible && targetId !== null && host.scrollTop + extentAtTop <= closedSlack - toolbarBleed) {
      return dismiss();
    }
    const result = next(state, { type: "rest", extent: scrollExtent() }, config);
    state = result.state;
    for (const effect of result.effects) {
      if (effect.type === "snap") {
        targetId = effect.id;
        options.onSnap(effect.id, effect.reason);
      }
    }
    if (state.restingIndex >= 0) {
      settle(config.snapPoints[state.restingIndex].id);
    }
  }
  function onVisibility(entries) {
    const entry = entries[entries.length - 1];
    if (entry.isIntersecting || !scrolledByGesture || flip || closing || targetId === null || !options.config().dismissible) {
      return;
    }
    dismiss();
  }
  function dismiss() {
    closing = "swipe";
    targetId = null;
    options.onDismiss();
  }
  function catchFlip() {
    if (!flip) {
      return;
    }
    const scroll = Math.max(
      0,
      flip.extentAt(performance.now() - flip.startTime) - extentAtTop
    );
    stopFlip();
    caught = marker(scroll, "start");
    host.append(caught);
    host.scrollTop = scroll;
    followScroll();
    trackScroll();
  }
  function releaseCatch() {
    caught?.remove();
    caught = null;
  }
  function animateTo(target, from, startTime, onFinish) {
    stopFlip();
    const reduced = options.reducedMotion();
    const isFade = reduced && Math.min(from, target) <= -toolbarBleed;
    const shown = isFade ? Math.max(from, target) : target;
    const scrolled = Math.max(extentAtTop, shown);
    host.scrollTop = scrolled - extentAtTop;
    const motion = reduced ? reducedMotionSettle(from, target, isFade) : springMotion(from, target);
    const sampled = motion.easing === null;
    const animation = sheet.animate(
      isFade ? { opacity: from < target ? [0, 1] : [1, 0] } : {
        translate: sampled ? sampleTranslate(motion, (extent) => `0 ${scrolled - extent}px`) : [`0 ${scrolled - from}px`, `0 ${scrolled - target}px`]
      },
      {
        duration: motion.duration,
        easing: isFade ? "linear" : motion.easing ?? "linear",
        fill: "both"
      }
    );
    startAt(animation, startTime);
    flip = {
      animation,
      to: target,
      extentAt: isFade ? () => shown : motion.extentAt,
      startTime,
      isFade
    };
    options.onMotion({
      type: "settle",
      extentAt: motion.extentAt,
      startTime,
      duration: motion.duration
    });
    animation.onfinish = () => {
      if (flip?.animation !== animation) {
        return;
      }
      flip = null;
      onFinish();
      if (target <= -toolbarBleed) {
        closedHold = animation;
        return;
      }
      animation.cancel();
      if (isIOS()) {
        const { minHeight } = sheet.style;
        sheet.style.minHeight = `${sheet.offsetHeight + 1}px`;
        void host.scrollHeight;
        sheet.style.minHeight = minHeight;
      }
    };
  }
  function springMotion(from, to) {
    const physics = options.config().physics;
    const solver = solveSpring(
      physics.response,
      physics.dampingRatio,
      from - to,
      0
    );
    const duration = Math.max(1, settleTime(solver));
    const isStill = Math.abs(to - from) < 0.5;
    return {
      duration,
      easing: isStill ? "linear" : supportsLinear() ? springLinearEasing(solver, from, to, duration) : null,
      extentAt: (elapsed) => to + solver.position(Math.max(0, elapsed))
    };
  }
  function stopFlip() {
    flip?.animation.cancel();
    flip = null;
    closedHold?.cancel();
    closedHold = null;
  }
  function settle(id) {
    const config = options.config();
    const index = config.snapPoints.findIndex((point) => point.id === id);
    state = initialState(config.snapPoints[index].extent, index);
    targetId = id;
    scrolledByGesture = false;
    host.style.pointerEvents = options.isInteractive(id) ? "none" : "auto";
    const atLargest = index === config.snapPoints.length - 1;
    for (const [area, [value, priority]] of scrollAreas) {
      if (atLargest) {
        area.style.setProperty("overflow-y", value, priority);
      } else {
        area.style.overflowY = "hidden";
      }
    }
    options.onRest(id);
    trackScroll();
  }
  function trackScroll() {
    if (!Timeline) {
      return;
    }
    const max = maxScroll();
    const timeline = new Timeline({ source: host, axis: "block" });
    options.onMotion({
      type: "timeline",
      timeline,
      extentAt: (progress) => Math.min(largestExtent2(), progress * max + extentAtTop)
    });
  }
  function moveTo(id, reason) {
    const point = options.config().snapPoints.find((entry) => entry.id === id);
    if (!point || closing === "close") {
      return;
    }
    closing = null;
    if (id !== targetId) {
      targetId = id;
      options.onSnap(id, reason);
    }
    const from = flip ? flip.extentAt(performance.now() - flip.startTime) : scrollExtent();
    animateTo(point.extent, from, performance.now(), () => settle(id));
  }
  return {
    open(id, animate) {
      closing = null;
      stopFlip();
      stopScroll?.();
      targetId = id;
      layout();
      const point = options.config().snapPoints.find((entry) => entry.id === id);
      if (!point) {
        return;
      }
      if (!animate) {
        host.scrollTop = point.extent - extentAtTop;
        return settle(id);
      }
      animateTo(
        point.extent,
        -toolbarBleed,
        performance.now() + openHold,
        () => settle(id)
      );
      const opening = flip;
      afterFirstFrame(view2, (frameTime) => {
        if (!opening || flip !== opening) {
          return;
        }
        opening.animation.startTime = frameTime;
        opening.startTime = frameTime;
        options.onMotionStart(frameTime);
      });
    },
    close() {
      const wasClosing = closing;
      closing = "close";
      if (wasClosing) {
        return;
      }
      targetId = null;
      stopScroll = setStyle(host, "overflow-y", "hidden");
      const from = flip ? flip.extentAt(performance.now() - flip.startTime) : scrollExtent();
      animateTo(
        -toolbarBleed,
        from,
        performance.now(),
        () => options.onRest(null)
      );
    },
    snapTo: moveTo,
    nudge() {
      if (closing || options.reducedMotion() || targetId === null) {
        return;
      }
      const point = options.config().snapPoints.find((entry) => entry.id === targetId);
      if (point) {
        animateTo(
          point.extent,
          point.extent - 20,
          performance.now(),
          () => settle(point.id)
        );
      }
    },
    relayout(_immediate, fallback) {
      if (closing || touching) {
        return;
      }
      const points = options.config().snapPoints;
      const kept = points.findIndex((point2) => point2.id === targetId);
      const wanted = points.findIndex((point2) => point2.id === fallback);
      const index = kept >= 0 ? kept : wanted >= 0 ? wanted : nearestIndex(
        points.map((point2) => point2.extent),
        scrollExtent()
      );
      const top = extentAtTop;
      layout();
      const point = points[index];
      if (point.id !== targetId) {
        targetId = point.id;
        options.onSnap(point.id, "content-resize");
      }
      if (flip) {
        const moving2 = flip;
        const now = performance.now();
        if (moving2.to !== point.extent || extentAtTop !== top) {
          animateTo(
            point.extent,
            moving2.isFade ? -toolbarBleed : moving2.extentAt(now - moving2.startTime),
            moving2.isFade ? moving2.startTime : Math.max(now, moving2.startTime),
            () => settle(point.id)
          );
          flip = Object.assign(moving2, flip);
        }
        return;
      }
      host.scrollTop = point.extent - extentAtTop;
      settle(point.id);
    },
    target: () => closing ? null : targetId,
    isMoving: () => !!flip || dragging,
    destroy() {
      stopFlip();
      releaseCatch();
      view2.clearTimeout(restTimer);
      view2.clearTimeout(gestureTimer);
      if (frame) {
        view2.cancelAnimationFrame(frame);
      }
      visibility.disconnect();
      offs.forEach((off) => off());
      for (const marker2 of markers) {
        marker2.remove();
      }
      for (const [area, [value, priority]] of scrollAreas) {
        area.style.setProperty("overflow-y", value, priority);
      }
      restoreChaining.forEach((restore) => restore());
      if (dragging) {
        options.onDragChange(false);
      }
      sheet.style.removeProperty("top");
      stopScroll?.();
      restoreSheet();
      restoreHost();
    }
  };
}
function inNestedLayer(el, sheet) {
  const layer = el.closest("[popover]");
  return !!layer && layer !== sheet && sheet.contains(layer);
}
function findScrollAreas(sheet) {
  const view2 = sheet.ownerDocument.defaultView ?? window;
  return Array.from(sheet.querySelectorAll("*")).filter(
    (el) => /auto|scroll/.test(view2.getComputedStyle(el).overflowY)
  );
}
var restTimeout, overscrollRoom, closedSlack;
var init_sheet_scroll_snap = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-scroll-snap.js"() {
    init_machine();
    init_projection();
    init_wheel_rest();
    init_spring();
    init_events();
    init_env();
    init_style();
    init_sheet_driver();
    init_sheet_effects();
    restTimeout = 120;
    overscrollRoom = 24;
    closedSlack = 2;
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-layers.js
function parentSheet(layer) {
  for (let up = layer.parent; up; up = up.parent) {
    const sheet = sheetLayers.get(up);
    if (sheet) {
      return sheet;
    }
  }
}
var sheetLayers;
var init_sheet_layers = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-layers.js"() {
    sheetLayers = /* @__PURE__ */ new WeakMap();
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/theme-color.js
function channels(color) {
  const match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(color);
  return match ? [match[1], match[2], match[3]].map(Number) : null;
}
function dimThemeColor(doc, alpha) {
  const metas = Array.from(
    doc.querySelectorAll('meta[name="theme-color"]')
  );
  const originals = metas.map((meta) => meta.content);
  const bases = originals.map((color) => channels(resolveColor(doc, color)));
  let written = -1;
  function write(dim) {
    const shade = Math.round(dim * alpha * 100) / 100;
    if (shade === written) {
      return;
    }
    written = shade;
    metas.forEach((meta, index) => {
      const base = bases[index];
      if (!base) {
        return;
      }
      meta.content = shade ? `rgb(${base.map((channel) => Math.round(channel * (1 - shade))).join(" ")})` : originals[index];
    });
  }
  function restore() {
    metas.forEach((meta, index) => meta.content = originals[index]);
    written = -1;
  }
  return { write, restore };
}
function resolveColor(doc, color) {
  const probe = doc.createElement("span");
  probe.style.color = color;
  probe.style.display = "none";
  doc.body.append(probe);
  const resolved = doc.defaultView?.getComputedStyle(probe).color ?? color;
  probe.remove();
  return resolved;
}
var init_theme_color = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/theme-color.js"() {
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet.js
function withDefaults(options) {
  return {
    side: () => "bottom",
    // check-code: allow return-type the literal would widen to `string[]`.
    snapPoints: () => ["content"],
    snapPoint: () => null,
    dismissible: () => true,
    modalAbove: () => void 0,
    // check-code: allow return-type the literal would widen to string.
    driver: () => "auto",
    expandOnScroll: () => true,
    physics: () => void 0,
    backdrop: () => void 0,
    hostBackdrop: false,
    outlets: () => [],
    parent: () => void 0,
    themeColor: () => false,
    preventEdgeSwipe: () => false,
    canMouseDrag: isDragSurface,
    onSnap: none3,
    onRest: none3,
    onDismissAttempt: none3,
    onDragChange: none3,
    onLayout: none3,
    ...withoutUndefined(options)
  };
}
function withoutUndefined(object) {
  return Object.fromEntries(
    Object.entries(object).filter(([, value]) => value !== void 0)
  );
}
function sheetAt(target) {
  for (let node = target instanceof Element ? target : null; node; ) {
    if (sheets.has(node)) {
      return node;
    }
    const root = node.getRootNode();
    node = node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }
  return null;
}
function inNestedLayer2(field, sheet) {
  const layer = field.closest("[popover]");
  return !!layer && layer !== sheet && sheet.contains(layer);
}
function usesScrollSnap(view2, options) {
  const driver = options.driver();
  if (driver !== "auto") {
    return driver === "scroll-snap";
  }
  return options.modalAbove() === void 0 && options.expandOnScroll() && !!view2.matchMedia?.("(hover: none) and (pointer: coarse)").matches;
}
function attachSheet(el, input2) {
  const options = withDefaults(input2);
  const { host } = options;
  const doc = el.ownerDocument;
  const view2 = doc.defaultView ?? window;
  const reducedMotion = view2.matchMedia?.("(prefers-reduced-motion: reduce)");
  let side = resolveSide(options.side(), el);
  let resolved = [];
  let size = 0;
  let physicsSource;
  let physics = sheetPhysics.ios;
  let theme;
  let restoreBackdrop;
  const config = {
    snapPoints: [],
    dimension: 0,
    dismissible: true,
    expandOnScroll: true,
    physics,
    contentScroll
  };
  const scrollSnap = side === "bottom" && usesScrollSnap(view2, options);
  sheets.add(el);
  let atEnd = endOf(host, side, el);
  const restoreStyles = [
    styleHost(host, side, atEnd),
    styleSheet(el, scrollSnap)
  ];
  let ancestors = [];
  const effects = createSheetEffects({
    sheet: el,
    backdrop: options.backdrop,
    dimmed: options.hostBackdrop ? host : void 0,
    outlets: options.outlets,
    ancestors: () => ancestors,
    themeColor: (dim) => theme?.write(dim)
  });
  function readConfig() {
    const source = options.physics();
    if (source !== physicsSource) {
      physicsSource = source;
      physics = source ? { ...sheetPhysics.ios, ...source } : sheetPhysics.ios;
    }
    config.physics = physics;
    config.dismissible = options.dismissible();
    config.expandOnScroll = options.expandOnScroll();
    return config;
  }
  let measured2 = false;
  function measure() {
    measured2 = true;
    const nextSide = resolveSide(options.side(), el);
    const nextAtEnd = endOf(host, nextSide, el);
    if (nextSide !== side || nextAtEnd !== atEnd) {
      side = nextSide;
      atEnd = nextAtEnd;
      restoreStyles[0]();
      restoreStyles[0] = styleHost(host, side, atEnd);
    }
    const height = host.clientHeight - (scrollSnap ? toolbarBleed : 0);
    const width = host.clientWidth;
    const container = isVertical2(side) ? height : width;
    el.style.setProperty("--available-height", `${height}px`);
    el.style.setProperty("--available-width", `${width}px`);
    viewportHeight ??= view2.visualViewport?.height;
    size = sizeAlong(el, side);
    const rootFontSize = parseFloat(view2.getComputedStyle(doc.documentElement).fontSize) || 16;
    const next2 = resolveSnapPoints(options.snapPoints(), {
      container,
      content: size,
      rootFontSize
    });
    if (!next2.length) {
      next2.push({
        id: "content",
        value: "content",
        extent: size,
        ids: ["content"]
      });
    }
    const changed2 = container !== config.dimension || next2.length !== resolved.length || next2.some(
      (point, index) => point.id !== resolved[index].id || Math.abs(point.extent - resolved[index].extent) >= 0.5
    );
    resolved = next2;
    config.dimension = container;
    config.snapPoints = resolved.map(({ id, extent }) => ({ id, extent }));
    effects.configure({
      snapExtents: config.snapPoints.map((point) => point.extent),
      undimmedIndex: findSnapIndex(resolved, options.modalAbove())
    });
    if (changed2) {
      reportLayout();
    }
    return changed2;
  }
  let destroyed = false;
  const valueOf = (id) => id === null ? null : resolved.find((point) => point.id === id)?.value ?? null;
  const driverOptions = {
    sheet: el,
    host,
    side: () => side,
    config: readConfig,
    size: () => size,
    closedExtent: () => closedExtentFor(side),
    reducedMotion: () => !!reducedMotion?.matches,
    owns: (target) => sheetAt(target) === el,
    canMouseDrag: options.canMouseDrag,
    onSnap: (id, reason, event) => {
      const value = valueOf(id);
      if (value !== null) {
        options.onSnap(value, reason, event);
      }
    },
    onRest(id) {
      if (destroyed) {
        return;
      }
      const point = resolved.find((entry) => entry.id === id);
      effects.apply(point?.extent ?? closedExtentFor(side), { rest: true });
      options.onRest(valueOf(id));
      if (revealAtRest && id !== null) {
        revealFocused();
      }
      revealAtRest = false;
    },
    onDismiss: options.onDismiss,
    onDismissAttempt: options.onDismissAttempt,
    onDragChange: options.onDragChange,
    isInteractive: (id) => sheet.isInteractiveAt(valueOf(id)),
    onFrame: (extent) => destroyed || effects.apply(extent),
    onMotion: (motion) => destroyed || effects.play(motion),
    onMotionStart: (startTime) => destroyed || effects.sync(startTime)
  };
  let attaching = true;
  function reportLayout() {
    if (!attaching) {
      return options.onLayout({ side, snapPoints: resolved });
    }
    queueMicrotask(
      () => destroyed || options.onLayout({ side, snapPoints: resolved })
    );
  }
  readConfig();
  const driver = scrollSnap ? createScrollSnapDriver(driverOptions) : createPointerDriver(driverOptions);
  el.setAttribute("data-driver", scrollSnap ? "scroll-snap" : "pointer");
  attaching = false;
  const observer = new ResizeObserver(() => {
    relayout(false);
  });
  observer.observe(el);
  observer.observe(host);
  let keyboardFrom = 0;
  let viewportHeight;
  let keyboardSlide = null;
  const offKeyboard = trackKeyboard(host, {
    before: () => keyboardFrom = el.getBoundingClientRect().top,
    after: followKeyboard2
  });
  const offs = [
    offKeyboard,
    // A listener that can cancel touches makes the browser wait for script
    // before it scrolls, so it's added only for a sheet that asks for it.
    ...options.preventEdgeSwipe() ? [
      on(doc, "touchstart", preventEdgeSwipe, {
        capture: true,
        passive: false
      })
    ] : [],
    ...isIOS() ? [
      on(doc, "touchend", focusWithoutScrolling, {
        capture: true,
        passive: false
      })
    ] : [],
    on(el, "focusin", revealWhenStill)
  ];
  function followKeyboard2() {
    relayout(true);
    revealFocused();
    const height = view2.visualViewport?.height;
    if (height === viewportHeight) {
      return;
    }
    viewportHeight = height;
    keyboardSlide?.cancel();
    keyboardSlide = null;
    const shift = keyboardFrom - el.getBoundingClientRect().top;
    if (Math.abs(shift) < 1 || reducedMotion?.matches) {
      return;
    }
    keyboardSlide = host.animate(
      { translate: [`0 ${shift}px`, "0 0"] },
      keyboardMotion
    );
  }
  function preventEdgeSwipe(event) {
    if (!event.cancelable) {
      return;
    }
    const touch2 = event.touches[0];
    if (!touch2 || touch2.clientX > edgeZone && touch2.clientX < view2.innerWidth - edgeZone) {
      return;
    }
    const target = event.target;
    if (target && (host.contains(target) || options.backdrop()?.contains(target))) {
      event.preventDefault();
    }
  }
  function focusWithoutScrolling(event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
      return;
    }
    if (!el.contains(target) || target === doc.activeElement || driver.isMoving() || !event.cancelable) {
      return;
    }
    event.preventDefault();
    target.focus({ preventScroll: true });
  }
  let revealAtRest = false;
  function revealWhenStill() {
    if (driver.isMoving()) {
      revealAtRest = true;
    } else {
      revealFocused();
    }
  }
  function revealFocused() {
    const field = doc.activeElement;
    if (!(field instanceof HTMLElement) || !el.contains(field) || field === el || inNestedLayer2(field, el)) {
      return;
    }
    const area = scrollAreaAt(field, el, "bottom");
    if (!area) {
      return;
    }
    const visual = view2.visualViewport;
    const visibleBottom = Math.min(
      area.getBoundingClientRect().bottom,
      visual ? visual.offsetTop + visual.height : view2.innerHeight
    );
    const { top, bottom } = field.getBoundingClientRect();
    const margin = 16;
    const areaTop = area.getBoundingClientRect().top;
    const delta = bottom + margin > visibleBottom ? bottom + margin - visibleBottom : top - margin < areaTop ? top - margin - areaTop : 0;
    if (delta) {
      area.scrollBy({
        top: delta,
        behavior: reducedMotion?.matches ? "instant" : "smooth"
      });
    }
  }
  function relayout(immediate) {
    const first = !measured2;
    if (measure() && !first) {
      driver.relayout(
        immediate,
        resolved[findSnapIndex(resolved, options.snapPoint())]?.id
      );
    }
  }
  function idOf2(point) {
    const index = findSnapIndex(resolved, point);
    return resolved[index >= 0 ? index : 0]?.id;
  }
  const sheet = {
    element: el,
    parent: options.parent,
    open(animate) {
      if (destroyed) {
        return;
      }
      ancestors = [];
      for (let parent = options.parent(); parent; parent = parent.parent()) {
        ancestors.push(parent.element);
      }
      measure();
      readConfig();
      if (options.themeColor()) {
        theme ??= dimThemeColor(doc, physics.dim);
      }
      if (animate) {
        effects.apply(closedExtentFor(side));
      }
      restoreBackdrop?.();
      const backdrop = options.backdrop();
      restoreBackdrop = backdrop && setStyles(backdrop, { "will-change": "opacity" });
      driver.open(idOf2(options.snapPoint()), animate);
    },
    close: () => destroyed || driver.close(),
    snapTo(point, reason) {
      const index = findSnapIndex(resolved, point);
      if (index >= 0 && resolved[index].id !== driver.target()) {
        driver.snapTo(resolved[index].id, reason);
      }
    },
    nudge: () => driver.nudge(),
    snapPoints: () => resolved,
    target: () => valueOf(driver.target()),
    isInteractiveAt: (point) => isAtOrBelow(resolved, point, options.modalAbove()),
    refresh() {
      relayout(false);
    },
    destroy() {
      destroyed = true;
      observer.disconnect();
      keyboardSlide?.cancel();
      offs.forEach((off) => off());
      driver.destroy();
      effects.destroy();
      restoreBackdrop?.();
      theme?.restore();
      restoreStyles.forEach((restore) => restore());
      el.style.removeProperty("--available-height");
      el.style.removeProperty("--available-width");
      el.removeAttribute("data-driver");
      sheets.delete(el);
    }
  };
  return sheet;
}
function styleHost(host, side, atEnd) {
  const vertical = isVertical2(side);
  return setStyles(host, {
    position: "fixed",
    inset: "0 0 var(--keyboard-inset, 0px) 0",
    width: "auto",
    height: "auto",
    "max-width": "none",
    "max-height": "none",
    margin: "0",
    padding: "0",
    border: "0",
    background: "transparent",
    color: "inherit",
    overflow: "visible",
    display: "flex",
    "flex-direction": vertical ? "column" : "row",
    "justify-content": atEnd ? "flex-end" : "flex-start",
    "pointer-events": "none"
  });
}
function styleSheet(sheet, scrollSnap) {
  return setStyles(sheet, {
    "pointer-events": "auto",
    // A scroll-snap sheet moves by scroll chaining, so a pull-down at the top of
    // its content must reach the viewport, which contains overscroll instead.
    "overscroll-behavior": scrollSnap ? "auto" : "contain",
    "will-change": "translate"
  });
}
var controls, isDragSurface, none3, sheets, edgeZone, keyboardMotion, endOf;
var init_sheet = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet.js"() {
    init_content_scroll();
    init_physics();
    init_snap_points();
    init_events();
    init_keyboard();
    init_env();
    init_sheet_axis();
    init_sheet_driver();
    init_sheet_effects();
    init_sheet_pointer();
    init_sheet_scroll_snap();
    init_theme_color();
    controls = 'a[href], button, label, summary, [tabindex]:not([tabindex="-1"]), [role="button"], [role="checkbox"], [role="link"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="radio"], [role="slider"], [role="switch"], [role="tab"], [role="treeitem"]';
    isDragSurface = (target) => !target.closest(controls);
    none3 = () => {
    };
    sheets = /* @__PURE__ */ new WeakSet();
    edgeZone = 24;
    keyboardMotion = {
      duration: 250,
      easing: "cubic-bezier(0.38, 0.7, 0.125, 1)"
    };
    endOf = (host, side, sheet) => isVertical2(side) ? side === "bottom" : side === "right" !== (sheet.ownerDocument.defaultView?.getComputedStyle(host).direction === "rtl");
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-presentation.js
var sheet_presentation_exports = {};
__export(sheet_presentation_exports, {
  prepareVariables: () => prepareVariables,
  presentSheet: () => presentSheet
});
function styleBackdrop(host) {
  const slot = host.getAttribute("data-slot");
  if (!slot) {
    return;
  }
  writeStyle(
    host.ownerDocument,
    `ui-sdk-sheet-${slot}`,
    `@layer ui-sdk { :where([data-slot="${slot}"])::backdrop { background: var(--sheet-backdrop, rgb(0 0 0 / 0.2)); pointer-events: auto } }`
  );
}
function isolate(container, keep2) {
  const restores2 = [];
  const walk = (node) => {
    for (const child of Array.from(node.children)) {
      if (keep2.includes(child)) {
        continue;
      }
      if (keep2.some((el) => el && child.contains(el))) {
        walk(child);
      } else if (child instanceof HTMLElement) {
        restores2.push(setStyle(child, "display", "none"));
      }
    }
  };
  walk(container);
  return () => restores2.forEach((restore) => restore());
}
function drillIn(el, popup, config) {
  let restore;
  const unbind = popup.bind(el, {
    ...config,
    position: void 0,
    inline: true,
    onShow() {
      const [parent, trigger] = config.drillIn();
      if (parent) {
        restore = isolate(parent, [el, trigger]);
      }
      return () => restore?.();
    },
    onClose() {
      restore?.();
      restore = setStyle(el, "display", "none");
    }
  });
  return () => {
    unbind();
    restore?.();
  };
}
function presentSheet(el, popup, config) {
  if (config.drillIn) {
    return drillIn(el, popup, config);
  }
  const host = config.host?.() ?? el.parentElement;
  if (!host) {
    return;
  }
  styleBackdrop(host);
  let sheet;
  return popup.bind(el, {
    ...config,
    position: void 0,
    host: () => host,
    onShow(layer) {
      const shown = showSheet(el, host, popup, config, layer);
      sheet = shown.sheet;
      return () => {
        shown.hide();
        sheet = void 0;
      };
    },
    onClose: () => sheet?.close()
  });
}
function showSheet(el, host, popup, config, layer) {
  let rest = null;
  const stackedOn = parentSheet(layer);
  const dimsHost = !config.backdrop?.();
  const sheet = attachSheet(el, {
    host,
    snapPoints: () => config.snapPoints ?? ["content"],
    snapPoint: () => rest,
    backdrop: config.backdrop,
    hostBackdrop: dimsHost,
    dismissible: config.dismissible,
    onDismissAttempt: config.onDismissAttempt,
    parent: () => stackedOn?.(),
    onSnap: (point) => rest = point,
    onDismiss(event) {
      popup.requestClose("swipe", event);
      requestAnimationFrame(() => {
        const point = rest ?? sheet.snapPoints()[0]?.value;
        if (layer.active() && point !== void 0) {
          sheet.snapTo(point, "imperative");
        }
      });
    }
  });
  sheetLayers.set(layer, () => sheet);
  config.onSheet?.(sheet);
  const offGrow = on(el, "focusin", (event) => {
    const largest = sheet.snapPoints().at(-1);
    if (largest && sheet.snapPoints().length > 1 && event.target.matches("input, textarea")) {
      sheet.snapTo(largest.value, "imperative");
    }
  });
  const color = dimsHost ? getComputedStyle(el).getPropertyValue("--sheet-backdrop") : "transparent";
  if (color) {
    host.style.setProperty("--sheet-backdrop", color);
  }
  if (layer.active()) {
    sheet.open(popup.opener() !== "initial");
  }
  return {
    sheet,
    hide() {
      offGrow();
      sheetLayers.delete(layer);
      sheet.destroy();
      config.onSheet?.(void 0);
      host.style.removeProperty("--sheet-backdrop");
    }
  };
}
var init_sheet_presentation = __esm({
  "../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/sheet-presentation.js"() {
    init_events();
    init_style();
    init_sheet();
    init_sheet_layers();
    init_sheet_effects();
  }
});

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/attrs.js
function openAttrs(open) {
  return {
    "data-open": open ? "" : void 0,
    "data-closed": open ? void 0 : ""
  };
}
function checkedAttrs(checked) {
  return {
    "data-checked": checked === true ? "" : void 0,
    "data-unchecked": checked === false ? "" : void 0,
    "data-indeterminate": checked === "indeterminate" ? "" : void 0
  };
}
var unsafeIdPart = /[\s%]/;
function idPart(value) {
  return unsafeIdPart.test(value) ? value.replace(/[\s%]/g, encodeURIComponent) : value;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/dev-stub.js
var dev = false;
function emit(_event) {
}
function warn(_message, _from, _detail) {
}
function note(_message, _from, _detail) {
}
function warnMissing(slots, _from) {
  return slots;
}
function exposeShortcuts(_list) {
}
function checkRoles(_slots, _from) {
}
function checkRole(_definition, _slot, _own, _role, _from, _live) {
}
function checkFocus(_focus, _slot, _el, _from) {
}
function expectControlled(_instance, _info, _current) {
}
function forgetControlled(_instance) {
}
function heardControlled(_instance, _options) {
}
function measured(read) {
  read();
}
var isMeasuring = () => false;
function checkEvent(_reason, _event, _from) {
}
function checkPrevented(_name, _prevented, _details, _from) {
}
function checkControlled(_from, _keys, _options, _paired) {
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/keep.js
var lifecycles = /* @__PURE__ */ new WeakMap();
var making;
var deferring = false;
var destroying = 0;
function whileDestroying(run) {
  destroying++;
  try {
    run();
  } finally {
    destroying--;
  }
}
function withLifecycle(make) {
  const outer = making;
  const lifecycle = { starts: [] };
  making = lifecycle;
  let instance;
  try {
    instance = make();
  } finally {
    making = outer;
  }
  lifecycles.set(instance, lifecycle);
  if (outer) {
    outer.starts.push(() => {
      keep(instance);
      return () => release(instance);
    });
  } else if (!deferring && typeof document !== "undefined") {
    keep(instance);
  }
  return instance;
}
function whenKept(start) {
  if (making) {
    making.starts.push(start);
  } else if (dev) {
    warn(
      "`whenKept` runs only while an instance is made, so this work never starts."
    );
  }
}
function extendLifecycle(instance, run) {
  const outer = making;
  const added = { starts: [] };
  making = added;
  try {
    run();
  } finally {
    making = outer;
  }
  const lifecycle = lifecycles.get(instance);
  if (!lifecycle) {
    return;
  }
  lifecycle.starts.push(...added.starts);
  for (const start of lifecycle.stops ? added.starts : []) {
    const stop = start();
    if (stop) {
      lifecycle.stops.push(stop);
    }
  }
}
function keep(instance) {
  const lifecycle = lifecycles.get(instance);
  if (!lifecycle || lifecycle.stops) {
    return;
  }
  const stops2 = lifecycle.stops = [];
  for (const start of lifecycle.starts) {
    const stop = start();
    if (stop) {
      stops2.push(stop);
    }
  }
}
function release(instance) {
  const lifecycle = lifecycles.get(instance);
  const stops2 = lifecycle?.stops;
  if (!stops2) {
    return;
  }
  lifecycle.stops = void 0;
  stops2.forEach((stop) => stop());
}
function discard(instance) {
  release(instance);
  lifecycles.delete(instance);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/controller.js
var attach = /* @__PURE__ */ Symbol.for("ui-sdk.controller.attach");
var detach = /* @__PURE__ */ Symbol.for("ui-sdk.controller.detach");
function attachController(controller, api) {
  ;
  controller?.[attach]?.(api);
}
function detachController(controller, api) {
  ;
  controller?.[detach]?.(api);
}
function connectController(context2, api) {
  let current = context2.options().controller;
  let kept = false;
  whenKept(() => {
    kept = true;
    attachController(current, api);
    return () => {
      kept = false;
      detachController(current, api);
    };
  });
  context2.onOptions(({ controller }) => {
    if (controller === current) {
      return;
    }
    detachController(current, api);
    current = controller;
    if (kept) {
      attachController(controller, api);
    }
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/derive.js
var derivations = /* @__PURE__ */ new WeakMap();
function register(store, derivation) {
  let list = derivations.get(store);
  if (!list) {
    derivations.set(store, list = []);
  }
  list.push(derivation);
}
function deriveFromOptions(context2, keys, derive) {
  register(context2.store, {
    from: "options",
    keys,
    derive
  });
}
function deriveState(context2, keys, derive, { live: live2 = true } = {}) {
  const { store } = context2;
  register(store, {
    from: "state",
    keys,
    derive
  });
  store.subscribe((liveOnly) => {
    if (liveOnly && !live2) {
      return;
    }
    const patch = derive(store.get());
    if (patch) {
      store.set(patch);
    }
  });
}
function withDerived(store, options, synced, state) {
  const list = derivations.get(store);
  if (!list) {
    return synced;
  }
  let result = synced ?? {};
  let copied = !synced;
  let hasKeys = !!synced;
  for (let index = 0; index < list.length; index++) {
    const derivation = list[index];
    if (!synced && derivation.from === "state") {
      continue;
    }
    const next2 = hasKeys ? { ...state, ...result } : state;
    const derived = derivation.from === "state" ? store.view(next2, () => derivation.derive(next2)) : derivation.derive(result, state, options);
    if (!derived && derivation.from === "options") {
      continue;
    }
    if (!copied) {
      result = { ...result };
      copied = true;
    }
    for (let keyIndex = 0; keyIndex < derivation.keys.length; keyIndex++) {
      const key = derivation.keys[keyIndex];
      if (derived && key in derived) {
        result[key] = derived[key];
        hasKeys = true;
      } else if (derivation.from === "state") {
        result[key] = next2[key];
        hasKeys = true;
      }
    }
  }
  return hasKeys ? result : void 0;
}
var derives = (store) => derivations.has(store);

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup.js
init_events();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/layers.js
init_events();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/platform.js
init_env();
function supportsTopLayer() {
  return isBrowser && typeof HTMLElement.prototype.showPopover === "function";
}
var portalWatchers = /* @__PURE__ */ new Set();
function watchPortals(watch) {
  const ref2 = new WeakRef(watch);
  portalWatchers.add(ref2);
  return () => {
    portalWatchers.delete(ref2);
  };
}
function portalTarget(container) {
  if (container) {
    for (const ref2 of portalWatchers) {
      const watch = ref2.deref();
      if (watch) {
        watch(container);
      } else {
        portalWatchers.delete(ref2);
      }
    }
    return container;
  }
  if (isBrowser && !supportsTopLayer()) {
    return document.body;
  }
  return null;
}
var places = /* @__PURE__ */ new WeakMap();
function renderedAt(node, place2) {
  places.set(node, place2);
}
function placeOf(node) {
  const place2 = places.get(node)?.();
  return place2?.isConnected ? place2 : void 0;
}
function rendersInside(outer, node) {
  let at = node;
  while (at && !outer.contains(at)) {
    const place2 = places.get(at)?.();
    at = place2?.isConnected ? place2 : at.parentNode ?? at.host;
  }
  return !!at;
}
function activeElement(doc = document) {
  let active2 = doc.activeElement;
  while (active2?.shadowRoot?.activeElement) {
    active2 = active2.shadowRoot.activeElement;
  }
  return active2;
}
function composedHops(node) {
  const hops = [node];
  let at = node;
  while (at) {
    const next2 = at.assignedSlot ?? at.parentNode ?? at.host;
    if (next2 && next2 !== at.parentNode) {
      hops.push(next2);
    }
    at = next2;
  }
  return hops;
}
function composedContains(container, node) {
  return composedHops(node).some((hop) => container.contains(hop));
}
function composedClosest(node, selector) {
  for (const hop of composedHops(node)) {
    const found2 = hop.closest?.(selector);
    if (found2) {
      return found2;
    }
  }
  return null;
}
var platformOverride;
var apple;
function isApple() {
  if (platformOverride) {
    return platformOverride === "apple";
  }
  return apple ??= isBrowser && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}
function initialApple() {
  return platformOverride === "apple";
}
var keyNames = {
  alt: "Alt",
  option: "Alt",
  opt: "Alt",
  shift: "Shift",
  ctrl: "Control",
  control: "Control",
  cmd: "Meta",
  command: "Meta",
  meta: "Meta",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  enter: "Enter",
  return: "Enter",
  escape: "Escape",
  esc: "Escape",
  tab: "Tab",
  space: "Space",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown"
};
function ariaKeys(shortcut, apple2) {
  return shortcut.split("+").map((key) => {
    const lower = key.toLowerCase();
    if (lower === "mod") {
      return apple2 ? "Meta" : "Control";
    }
    if (keyNames[lower]) {
      return keyNames[lower];
    }
    return key.length > 1 ? key[0].toUpperCase() + key.slice(1) : key.toUpperCase();
  }).join("+");
}
function ariaKeyshortcuts(shortcut, apple2 = isApple()) {
  return eachShortcut(shortcut).map((one) => ariaKeys(one, apple2)).join(" ");
}
var appleGlyphs = {
  Meta: "\u2318",
  Control: "\u2303",
  Alt: "\u2325",
  Shift: "\u21E7",
  Backspace: "\u232B",
  Delete: "\u2326",
  Enter: "\u21A9",
  Escape: "\u238B",
  Tab: "\u21E5",
  Space: "\u2423",
  ArrowUp: "\u2191",
  ArrowDown: "\u2193",
  ArrowLeft: "\u2190",
  ArrowRight: "\u2192",
  PageUp: "\u21DE",
  PageDown: "\u21DF",
  Home: "\u2196",
  End: "\u2198"
};
var appleModifiers = ["Control", "Alt", "Shift", "Meta"];
var appleRank = (key) => {
  const rank = appleModifiers.indexOf(key);
  return rank === -1 ? appleModifiers.length : rank;
};
var names = {
  Control: "Ctrl",
  Delete: "Del",
  Escape: "Esc",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right"
};
function formatShortcut(shortcut, apple2 = isApple()) {
  const aria = ariaKeys(eachShortcut(shortcut)[0] ?? "", apple2);
  if (!aria) {
    return "";
  }
  const keys = aria.split("+");
  const text = apple2 ? keys.sort((a, b) => appleRank(a) - appleRank(b)).map((key) => appleGlyphs[key] ?? key).join("") : keys.map((key) => names[key] ?? key).join("+");
  return `\u2066${text}\u2069`;
}
function matchesKey(event, key) {
  const typed = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === "Space") {
    return typed === " ";
  }
  if (!/^[A-Z0-9]$/.test(key)) {
    return typed.toLowerCase() === key.toLowerCase();
  }
  if (typed === key.toLowerCase()) {
    return true;
  }
  if (/^[a-z0-9]$/.test(typed)) {
    return false;
  }
  return event.code === (/\d/.test(key) ? `Digit${key}` : `Key${key}`);
}
var punctuation = {
  ",": ["Comma", "<"],
  ".": ["Period", ">"],
  "/": ["Slash", "?"],
  ";": ["Semicolon", ":"],
  "'": ["Quote", '"'],
  "[": ["BracketLeft", "{"],
  "]": ["BracketRight", "}"],
  "-": ["Minus", "_"],
  "=": ["Equal", "+"],
  "`": ["Backquote", "~"],
  "\\": ["Backslash", "|"]
};
function matchesPunctuation(event, key) {
  const physical = punctuation[key];
  if (!physical || event.code !== physical[0]) {
    return false;
  }
  return event.key === physical[1] || !/^[!-~]$/.test(event.key);
}
var parsed = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()];
var alternatives = /* @__PURE__ */ new Map();
function eachShortcut(shortcut) {
  return shortcut.split(/\s+/).filter(Boolean);
}
function matchesKeys(event, shortcut, apple2) {
  const cache = parsed[+apple2];
  let keys = cache.get(shortcut);
  if (!keys) {
    cache.set(shortcut, keys = ariaKeys(shortcut, apple2).split("+"));
  }
  const key = keys.at(-1);
  const shift = keys.includes("Shift");
  const alt = keys.includes("Alt");
  const symbol = !shift && key.length === 1 && !/\d/.test(key) && key.toLowerCase() === key.toUpperCase();
  const typed = matchesKey(event, key);
  return (typed || (shift || alt) && matchesPunctuation(event, key)) && event.metaKey === keys.includes("Meta") && event.ctrlKey === keys.includes("Control") && event.altKey === alt && (typed && symbol || event.shiftKey === shift);
}
function matchedShortcut(event, shortcut, apple2 = isApple()) {
  if (typeof event.key !== "string") {
    return void 0;
  }
  let all = alternatives.get(shortcut);
  if (!all) {
    alternatives.set(shortcut, all = eachShortcut(shortcut));
  }
  return all.find((one) => matchesKeys(event, one, apple2));
}
function hasCommandModifier(keys) {
  return /(^|\+)(Meta|Control|Alt)(\+|$)/.test(ariaKeys(keys, true));
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/scrollbar.js
function onScrollbar(point, box) {
  const { x, y } = point;
  const { borders } = box;
  const inBorders = x >= borders.left && x < box.width - borders.right && y >= borders.top && y < box.height - borders.bottom;
  const inPadding = x >= box.clientLeft && x < box.clientLeft + box.clientWidth && y >= box.clientTop && y < box.clientTop + box.clientHeight;
  return inBorders && !inPadding;
}
function pressedScrollbar(event, target) {
  if (!(target instanceof Element)) {
    return false;
  }
  const doc = target.ownerDocument;
  if (target === doc.documentElement) {
    return event.clientX >= target.clientWidth || event.clientY >= target.clientHeight;
  }
  if (target.clientWidth === 0 && target.clientHeight === 0) {
    return false;
  }
  const rect = target.getBoundingClientRect();
  const style = getComputedStyle(target);
  return onScrollbar(
    { x: event.clientX - rect.left, y: event.clientY - rect.top },
    {
      width: rect.width,
      height: rect.height,
      clientLeft: target.clientLeft,
      clientTop: target.clientTop,
      clientWidth: target.clientWidth,
      clientHeight: target.clientHeight,
      borders: {
        top: parseFloat(style.borderTopWidth) || 0,
        right: parseFloat(style.borderRightWidth) || 0,
        bottom: parseFloat(style.borderBottomWidth) || 0,
        left: parseFloat(style.borderLeftWidth) || 0
      }
    }
  );
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/layers.js
var realm = globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.layers@2")] ??= {
  stack: [],
  listening: /* @__PURE__ */ new Map()
};
function persistent() {
  return realm.persistent ??= /* @__PURE__ */ new Set();
}
function inPersistentLayer(target) {
  for (const el of persistent()) {
    if (composedContains(el, target)) {
      return true;
    }
  }
  return false;
}
function persistentLayers() {
  return [...persistent()].filter((el) => el.isConnected);
}
function layerCount() {
  return realm.pushed ?? 0;
}
function openedSince(order) {
  return active().some((layer) => (layer.order ?? 0) > order);
}
function active() {
  return realm.stack.filter((layer) => layer.active());
}
function activeLayers() {
  return active();
}
function lastEscape() {
  return realm.escapeAt ?? -Infinity;
}
function insideTree(layer, target, event) {
  return insideTreeAt(layer, composedHops(target), event);
}
function insideTreeAt(layer, hops, event) {
  if (hops.some((hop) => layer.contains(hop, event))) {
    return true;
  }
  return active().some(
    (other) => other.parent === layer && (hops.some((hop) => other.covers?.(hop)) || insideTreeAt(other, hops, event))
  );
}
function listen(doc, win) {
  let swallowClick = false;
  let touch2;
  let pending2;
  function plan(event, target, point) {
    const dismissed = [];
    let consume = false;
    if (inPersistentLayer(target)) {
      return { dismissed, consume };
    }
    for (const layer of [...realm.stack].reverse()) {
      if (layer.active()) {
        if (insideTree(layer, target, event)) {
          break;
        }
        if (layer.shield && consume) {
          break;
        }
        if (layer.modal !== false) {
          consume = true;
        }
        dismissed.push(layer);
        if (layer.shield) {
          break;
        }
      } else if (layer.exiting?.()) {
        if (insideTree(layer, target, event)) {
          break;
        }
        if (layer.modal === false) {
          continue;
        }
        if (layer.overBackdrop?.(point.x, point.y)) {
          consume = true;
        }
        break;
      }
    }
    return { dismissed, consume };
  }
  function dismiss(event, target, point) {
    const { dismissed, consume } = plan(event, target, point);
    for (const layer of dismissed) {
      layer.onOutsidePress?.(event);
    }
    return consume;
  }
  const offPointerDown = on(
    win,
    "pointerdown",
    (event) => {
      swallowClick = false;
      const target = event.composedPath()[0];
      if (event.pointerType === "touch") {
        touch2 = { x: event.clientX, y: event.clientY, target };
        return;
      }
      touch2 = void 0;
      pending2 = void 0;
      if (pressedScrollbar(event, target)) {
        return;
      }
      const point = { x: event.clientX, y: event.clientY };
      const { dismissed, consume } = plan(event, target, point);
      if (dismissed[0]?.outsidePress === "click") {
        if (event.button !== 0) {
          return;
        }
        pending2 = { layer: dismissed[0], target, point };
        if (consume) {
          event.preventDefault();
          swallowClick = true;
        }
        return;
      }
      if (consume) {
        event.preventDefault();
        swallowClick = true;
      }
      for (const layer of dismissed) {
        layer.onOutsidePress?.(event);
      }
    },
    { capture: true }
  );
  const offPointerUp = on(
    win,
    "pointerup",
    (event) => {
      const press2 = pending2;
      pending2 = void 0;
      if (!press2 || !press2.layer.active()) {
        return;
      }
      if (insideTree(press2.layer, event.composedPath()[0], event)) {
        return;
      }
      dismiss(event, press2.target, press2.point);
    },
    { capture: true }
  );
  const offClick = on(
    win,
    "click",
    (event) => {
      if (swallowClick && event.detail) {
        swallowClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      swallowClick = false;
      if (!touch2) {
        return;
      }
      const press2 = touch2;
      touch2 = void 0;
      if (Math.hypot(event.clientX - press2.x, event.clientY - press2.y) > 10) {
        return;
      }
      if (dismiss(event, press2.target, { x: press2.x, y: press2.y })) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    { capture: true }
  );
  const offKey = on(doc, "keydown", (event) => escapeTop(doc, event));
  const offBlur = on(win, "blur", (event) => {
    for (const layer of active().reverse()) {
      layer.onBlur?.(event);
    }
  });
  return () => {
    offPointerDown();
    offPointerUp();
    offKey();
    offBlur();
    if (!swallowClick) {
      return offClick();
    }
    const off = () => (offClick(), offNext(), offSwallowed());
    const offNext = on(win, "pointerdown", off, { capture: true });
    const offSwallowed = on(win, "click", off, { capture: true });
  };
}
function layerContains(layer, target) {
  return insideTree(layer, target);
}
function findLayer(target) {
  const hops = composedHops(target);
  return active().reverse().find((layer) => hops.some((hop) => layer.contains(hop)));
}
function markClosed(target) {
  realm.closed = target;
  setTimeout(() => {
    if (realm.closed === target) {
      realm.closed = void 0;
    }
  });
}
function lastClosed() {
  return realm.closed;
}
function report() {
  if (!dev) {
    return;
  }
  emit({
    type: "layers",
    stack: realm.stack.map((layer) => ({
      component: layer.component ?? "popup",
      id: layer.id ?? "",
      modal: layer.modal,
      blocking: !!layer.blocking,
      el: layer.el
    }))
  });
}
function listenIn(doc) {
  const win = doc.defaultView;
  if (!win) {
    return () => {
    };
  }
  let entry = realm.listening.get(doc);
  if (!entry) {
    realm.listening.set(doc, entry = { layers: 0, stop: listen(doc, win) });
  }
  const current = entry;
  current.layers++;
  return () => {
    if (--current.layers > 0) {
      return;
    }
    realm.listening.delete(doc);
    current.stop();
  };
}
function documentOf(layer) {
  return layer.el?.ownerDocument ?? document;
}
function escapeTarget(doc) {
  return active().reverse().find(
    (layer) => documentOf(layer) === doc && layer.takesEscape?.() !== false
  );
}
function escapeTop(doc, event, from) {
  if (event.key !== "Escape" || event.defaultPrevented || isComposing(event)) {
    return;
  }
  const target = escapeTarget(doc);
  if (!target?.onEscape || from && target !== from) {
    return;
  }
  realm.escapeAt = performance.now();
  target.onEscape(event);
}
function escapesLayerAbove(order, doc = document) {
  const target = escapeTarget(doc);
  return !!target?.onEscape && (target.order ?? 0) > order;
}
function escapeLayer(layer, event) {
  escapeTop(documentOf(layer), event, layer);
}
function pushLayer(layer) {
  realm.pushed = (realm.pushed ?? 0) + 1;
  layer.order = realm.pushed;
  realm.stack.push(layer);
  const stopListening = listenIn(documentOf(layer));
  report();
  let popped = false;
  return () => {
    if (popped) {
      return;
    }
    popped = true;
    const index = realm.stack.indexOf(layer);
    if (index !== -1) {
      realm.stack.splice(index, 1);
    }
    stopListening();
    report();
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/modal.js
init_events();
init_env();
init_style();
var shared = globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.modal@2")] ??= {
  holders: /* @__PURE__ */ new WeakMap(),
  thaw: /* @__PURE__ */ new WeakMap(),
  inert: /* @__PURE__ */ new WeakMap()
};
var watches = shared.watches ??= /* @__PURE__ */ new WeakMap();
function lockScroll(doc = document, modal) {
  const token = {};
  let tokens = shared.holders.get(doc);
  if (!tokens) {
    shared.holders.set(doc, tokens = /* @__PURE__ */ new Set());
  }
  if (!tokens.size) {
    shared.thaw.set(doc, freezeScroller(doc));
  }
  tokens.add(token);
  const unguard = modal && isIOS() ? guardTouch(modal) : void 0;
  return () => {
    if (!tokens.delete(token)) {
      return;
    }
    unguard?.();
    if (tokens.size) {
      return;
    }
    shared.thaw.get(doc)?.();
    shared.thaw.delete(doc);
  };
}
function scrollLockStyles({
  scrollbar,
  gutter,
  padding
}) {
  const styles = {
    overflow: "hidden",
    // Smooth scrolling would animate when the lock lifts.
    "scroll-behavior": "auto"
  };
  if (scrollbar > 0) {
    if (gutter) {
      styles["scrollbar-gutter"] = "stable";
    } else {
      styles["padding-right"] = `${padding + scrollbar}px`;
    }
  }
  return styles;
}
function freezeScroller(doc) {
  const { scroller, gutter, padding } = early.get(doc) ?? measureScroller(doc);
  const styles = scrollLockStyles({
    scrollbar: gutter,
    gutter: cssSupports("scrollbar-gutter", "stable"),
    padding
  });
  const restores2 = Object.entries(styles).map(
    ([name, value]) => setStyle(scroller, name, value)
  );
  if (gutter > 0) {
    restores2.push(
      setStyle(doc.documentElement, "--scrollbar-width", `${gutter}px`)
    );
  }
  return () => restores2.forEach((restore) => restore());
}
var early = /* @__PURE__ */ new WeakMap();
function measureScrollerEarly(doc) {
  if (early.has(doc)) {
    return;
  }
  early.set(doc, measureScroller(doc));
  setTimeout(() => early.delete(doc));
}
function measureScroller(doc) {
  const view2 = doc.defaultView ?? window;
  const scroller = documentScroller(doc, view2);
  const computed = view2.getComputedStyle(scroller);
  return {
    scroller,
    gutter: gutterWidth(scroller, doc, view2, computed),
    padding: parseFloat(computed.paddingRight) || 0
  };
}
function documentScroller(doc, view2) {
  const { body, documentElement: root } = doc;
  if (!body || view2.getComputedStyle(root).overflowY === "visible") {
    return root;
  }
  return /auto|scroll/.test(view2.getComputedStyle(body).overflowY) ? body : root;
}
function gutterWidth(scroller, doc, view2, computed) {
  if (scroller === doc.documentElement) {
    return view2.innerWidth - scroller.clientWidth;
  }
  const borders = (parseFloat(computed.borderLeftWidth) || 0) + (parseFloat(computed.borderRightWidth) || 0);
  return scroller.offsetWidth - scroller.clientWidth - borders;
}
function canScroll(el, view2) {
  const style = view2.getComputedStyle(el);
  const vertical = /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight;
  const horizontal = /auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth;
  return vertical || horizontal;
}
function insideScroller(el, view2) {
  const { body, documentElement } = el.ownerDocument;
  for (let node = el; node && node !== body && node !== documentElement; node = node.parentElement ?? (node.parentNode instanceof ShadowRoot ? node.parentNode.host : null)) {
    if (canScroll(node, view2)) {
      return true;
    }
  }
  return false;
}
function touchOwner(start) {
  if (start.fingers > 1 || start.zoomed) {
    return "browser";
  }
  if (start.scroller || start.slider || start.selecting) {
    return "element";
  }
  return "page";
}
var guardRule = "@layer ui-sdk { [data-scroll-guard], [data-scroll-guard] * { overscroll-behavior: contain } }";
var tapSlop = 8;
function guardTouch(modal) {
  const doc = modal.ownerDocument;
  const view2 = doc.defaultView ?? window;
  writeStyle(doc, "ui-sdk-scroll-guard", guardRule);
  const marked = !modal.hasAttribute("data-scroll-guard");
  if (marked) {
    modal.setAttribute("data-scroll-guard", "");
  }
  let owner2 = "browser";
  let start = { x: 0, y: 0 };
  let stopped = false;
  let tap = true;
  const offStart = on(
    doc,
    "touchstart",
    (event) => {
      const [first] = event.composedPath();
      const target = first instanceof Element ? first : null;
      const touch2 = event.touches[0];
      start = { x: touch2?.clientX ?? 0, y: touch2?.clientY ?? 0 };
      stopped = false;
      tap = true;
      owner2 = touchOwner({
        fingers: event.touches.length,
        zoomed: (view2.visualViewport?.scale ?? 1) !== 1,
        scroller: !!target && insideScroller(target, view2),
        slider: !!target?.closest('input[type="range"]'),
        selecting: doc.getSelection()?.type === "Range"
      });
    },
    { capture: true, passive: true }
  );
  const offMove = on(
    doc,
    "touchmove",
    (event) => {
      const touch2 = event.touches[0];
      if (!touch2 || Math.hypot(touch2.clientX - start.x, touch2.clientY - start.y) > tapSlop) {
        tap = false;
      }
      if (owner2 === "page" && event.cancelable) {
        event.preventDefault();
        stopped = true;
      }
    },
    { passive: false }
  );
  const offEnd = on(
    doc,
    "touchend",
    (event) => {
      const [target] = event.composedPath();
      if (event.defaultPrevented || !stopped || !tap || !event.cancelable || !(target instanceof view2.Element)) {
        return;
      }
      event.preventDefault();
      target.closest("input, textarea, select, [contenteditable]")?.focus();
      if (target instanceof view2.HTMLElement) {
        target.click();
      } else {
        target.dispatchEvent(
          new view2.MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            composed: true
          })
        );
      }
    },
    { passive: false }
  );
  return () => {
    offStart();
    offMove();
    offEnd();
    if (marked) {
      modal.removeAttribute("data-scroll-guard");
    }
  };
}
var liveRegions = [
  '[aria-live]:not([data-slot="carousel-content"]):not([data-slot="calendar-heading"])',
  '[role="status"]',
  '[role="alert"]',
  '[role="log"]',
  "output"
].map((selector) => `${selector}:not([aria-live="off"])`).join(",");
function parentOf(node) {
  const parent = node.parentNode;
  return parent instanceof ShadowRoot ? parent.host : parent;
}
function applyInert(keep2) {
  const doc = keep2[0]?.ownerDocument ?? document;
  const all = [
    ...keep2,
    ...Array.from(doc.querySelectorAll(liveRegions)),
    ...persistentLayers()
  ];
  const targets = all.filter(
    (el) => !all.some((other) => other !== el && other.contains(el))
  );
  const keepSet = /* @__PURE__ */ new Set();
  for (const el of targets) {
    for (let node = el; node; node = parentOf(node)) {
      keepSet.add(node);
    }
  }
  const changed2 = [];
  for (const el of targets) {
    for (let node = el; node && node !== doc.body; node = parentOf(node)) {
      for (const sibling of Array.from(
        node.parentNode?.children ?? []
      )) {
        if (keepSet.has(sibling) || !(sibling instanceof HTMLElement)) {
          continue;
        }
        const count2 = shared.inert.get(sibling) ?? (sibling.inert ? Infinity : 0);
        if (count2 === Infinity) {
          continue;
        }
        if (count2 === 0) {
          watches.get(sibling)?.();
          watches.delete(sibling);
          sibling.inert = true;
        }
        if (!watches.has(sibling)) {
          watchInert(sibling);
        }
        shared.inert.set(sibling, count2 + 1);
        changed2.push(sibling);
      }
    }
  }
  const release4 = () => {
    for (const el of changed2) {
      const count2 = shared.inert.get(el);
      if (count2 === void 0) {
        continue;
      }
      if (count2 <= 1) {
        const wrote = watches.get(el)?.();
        watches.delete(el);
        el.inert = !!wrote;
        shared.inert.delete(el);
      } else {
        shared.inert.set(el, count2 - 1);
      }
    }
  };
  return Object.assign(release4, { changed: changed2 });
}
function watchInert(el) {
  const Observer = el.ownerDocument.defaultView?.MutationObserver;
  if (!Observer) {
    return;
  }
  let wrote = false;
  let removed = false;
  const note2 = (records) => {
    wrote ||= records.length > 0;
    removed ||= records.some((record2) => record2.oldValue === null);
  };
  const observer = new Observer(note2);
  observer.observe(el, { attributeFilter: ["inert"], attributeOldValue: true });
  watches.set(el, () => {
    note2(observer.takeRecords());
    observer.disconnect();
    return wrote && !removed && el.hasAttribute("inert");
  });
}
function inertOutside(keep2) {
  let current = keep2;
  let release4 = applyInert(current);
  let done = false;
  const Observer = keep2[0]?.ownerDocument.defaultView?.MutationObserver;
  const outside = (node) => node.isConnected && !current.some((kept) => kept.contains(node));
  const moves2 = Observer && new Observer((records) => {
    const movedIn = records.some((record2) => record2.addedNodes.length) && release4.changed.some((el) => current.some((kept) => kept.contains(el)));
    const movedOut = records.some(
      (record2) => [...record2.removedNodes].some(outside)
    );
    const addedOutside = records.some((record2) => [...record2.addedNodes].some(outside));
    if (movedIn || movedOut || addedOutside) {
      swap(current);
    }
  });
  const observeKept = () => {
    moves2?.disconnect();
    moves2?.observe(keep2[0].ownerDocument.body, { childList: true, subtree: true });
    for (const el of current) {
      moves2?.observe(el, { childList: true, subtree: true });
    }
  };
  const swap = (next2) => {
    const previous = release4;
    current = next2;
    release4 = applyInert(next2);
    previous();
    observeKept();
  };
  observeKept();
  return Object.assign(
    () => {
      if (done) {
        return;
      }
      done = true;
      moves2?.disconnect();
      release4();
    },
    {
      keep(el) {
        if (done) {
          return () => {
          };
        }
        swap([...current, el]);
        return () => {
          if (!done) {
            swap(current.filter((node) => node !== el));
          }
        };
      }
    }
  );
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/trusted.js
var trusted = (event) => event.isTrusted;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/modality.js
var modality = "pointer";
var installed = false;
var scheduled = false;
var restoring = false;
var moving = false;
var windowLeft = false;
var lastPointer = "mouse";
var pointerPressed = false;
var forgetPointerPress = () => pointerPressed = false;
var cameFrom = /* @__PURE__ */ new WeakMap();
var keyTarget = null;
var forgetKeyTarget = () => keyTarget = null;
function noteKey(event) {
  if (event.key !== "Enter" && event.key !== " ") {
    return;
  }
  keyTarget = event.target;
  setTimeout(forgetKeyTarget);
}
function noteKeydown(event) {
  noteKey(event);
  windowLeft = false;
  const modifierOnly = event.metaKey || event.ctrlKey || event.altKey || /^(Meta|Control|Alt|Shift)$/.test(event.key);
  if (event.key === "Tab" || !modifierOnly) {
    modality = "keyboard";
  }
}
function notePress(event) {
  modality = "pointer";
  windowLeft = false;
  if (!("pointerType" in event)) {
    if (!pointerPressed) {
      lastPointer = "touch";
    }
    return;
  }
  pointerPressed = true;
  setTimeout(forgetPointerPress);
  const type = event.pointerType;
  lastPointer = isSyntheticPointer(event) ? "virtual" : type === "touch" || type === "pen" ? type : "mouse";
}
function noteFocus(event) {
  const from = event.relatedTarget;
  if (from) {
    cameFrom.set(event.composedPath()[0], new WeakRef(from));
  }
}
function focusedBefore(el, inside) {
  const seen = /* @__PURE__ */ new Set();
  let from = el;
  while (from && inside(from) && !seen.has(from)) {
    seen.add(from);
    from = cameFrom.get(from)?.deref();
  }
  return from && !inside(from) ? from : void 0;
}
function install() {
  if (installed || typeof document === "undefined") {
    return;
  }
  installed = true;
  document.addEventListener("keydown", noteKeydown, true);
  document.addEventListener("keyup", noteKey, true);
  document.addEventListener("pointerdown", notePress, true);
  document.addEventListener("focusin", noteFocus, true);
  document.addEventListener("touchstart", notePress, {
    capture: true,
    passive: true
  });
  window.addEventListener("blur", (event) => {
    if (event.target === window) {
      windowLeft = true;
    }
  });
}
function trackInput() {
  if (installed || scheduled) {
    return;
  }
  scheduled = true;
  queueMicrotask(install);
}
function isSyntheticPointer(event) {
  if (event.type === "pointermove") {
    return false;
  }
  if (event.width === 0 && event.height === 0 && event.pressure === 0) {
    return true;
  }
  return event.pointerType === "mouse" && event.width === 1 && event.height === 1 && event.pressure === 0 && event.detail === 0;
}
function clickSource(event) {
  if (event.detail > 0) {
    return lastPointer;
  }
  const fromKey = !!keyTarget && keyTarget.contains(event.target);
  return fromKey ? "keyboard" : "virtual";
}
function isKeyboardContextMenu(event) {
  const { pointerType } = event;
  return event.type === "contextmenu" && event.button !== 2 && !event.ctrlKey && pointerType !== "touch" && pointerType !== "pen";
}
var currentSource = () => modality === "keyboard" ? "keyboard" : lastPointer;
function sourceOf(event) {
  install();
  if (!event) {
    return currentSource();
  }
  if (!trusted(event)) {
    return "programmatic";
  }
  if (event.type.startsWith("key") || isKeyboardContextMenu(event)) {
    return "keyboard";
  }
  if (event.type.startsWith("touch")) {
    return "touch";
  }
  if (event.type === "click") {
    return clickSource(event);
  }
  const pointerType = event.pointerType;
  if (pointerType === "mouse" || pointerType === "touch" || pointerType === "pen") {
    return isSyntheticPointer(event) ? "virtual" : pointerType;
  }
  if ("button" in event) {
    return lastPointer;
  }
  return currentSource();
}
function restoreFocus(el) {
  install();
  restoring = true;
  try {
    el.focus({ preventScroll: true });
  } finally {
    restoring = false;
  }
}
function moveFocus(el) {
  install();
  moving = true;
  try {
    el.focus({ preventScroll: true });
  } finally {
    moving = false;
  }
}
var modalityOf = (opener) => /^(pointer|touch|hover|mouse|pen)$/.test(opener) ? "pointer" : "keyboard";
function trackModality(el, initial, keys) {
  let current = initial;
  let last;
  const write = (next2) => {
    current = next2;
    if (el.getAttribute("data-modality") !== next2) {
      el.setAttribute("data-modality", next2);
    }
  };
  write(initial);
  const onKey = (event) => {
    const { metaKey, ctrlKey, key } = event;
    if (metaKey || ctrlKey || /^(Meta|Control|Alt|Shift)$/.test(key)) {
      return;
    }
    const path = event.composedPath();
    if (path.includes(el) || keys?.().some((own) => own && path.includes(own))) {
      write("keyboard");
    }
  };
  const onDown2 = (event) => {
    if (sourceOf(event) !== "virtual") {
      write("pointer");
    }
  };
  const onMove2 = (event) => {
    const point = { x: event.clientX, y: event.clientY };
    const moved = last && Math.hypot(point.x - last.x, point.y - last.y) > 2;
    last = point;
    if (moved && current !== "pointer") {
      write("pointer");
    }
  };
  const roots3 = keys ? /* @__PURE__ */ new Set([el.getRootNode(), el.ownerDocument]) : [el];
  roots3.forEach((root) => root.addEventListener("keydown", onKey, true));
  el.addEventListener("pointerdown", onDown2, true);
  el.addEventListener("pointermove", onMove2, true);
  return () => {
    roots3.forEach((root) => root.removeEventListener("keydown", onKey, true));
    el.removeEventListener("pointerdown", onDown2, true);
    el.removeEventListener("pointermove", onMove2, true);
    el.removeAttribute("data-modality");
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/order.js
var following = 4;
var isAfter = (node, later2) => !!(node.compareDocumentPosition(later2) & following);
var documentOrder = (a, b) => isAfter(a, b) ? -1 : 1;
var walkFrom = 16;
var walkPerEntry = 32;
function inDocumentOrder(entries) {
  const count2 = entries.length;
  if (count2 <= 1) {
    return entries;
  }
  const firstParent = entries[0].el.parentNode;
  if (firstParent) {
    let sameParent = true;
    let contiguous = true;
    for (let index = 1; index < count2; index++) {
      const el = entries[index].el;
      if (el.parentNode !== firstParent) {
        sameParent = false;
        break;
      }
      if (contiguous && entries[index - 1].el.nextElementSibling !== el) {
        contiguous = false;
      }
    }
    if (sameParent) {
      if (contiguous) {
        return entries;
      }
      if ("firstElementChild" in firstParent) {
        const byElement = /* @__PURE__ */ new Map();
        for (let index = 0; index < count2; index++) {
          byElement.set(entries[index].el, entries[index]);
        }
        const sorted = [];
        let budget = count2 * walkPerEntry;
        for (let child = firstParent.firstElementChild; child && budget--; child = child.nextElementSibling) {
          const entry = byElement.get(child);
          if (entry && sorted.push(entry) === count2) {
            return sorted;
          }
        }
      }
    }
  }
  let container = count2 < walkFrom ? null : firstParent;
  while (container) {
    let containsAll = true;
    for (let index = 0; index < count2; index++) {
      if (!container.contains(entries[index].el)) {
        containsAll = false;
        break;
      }
    }
    if (containsAll) {
      break;
    }
    container = container.parentNode;
  }
  if (container) {
    const byElement = /* @__PURE__ */ new Map();
    for (let index = 0; index < count2; index++) {
      byElement.set(entries[index].el, entries[index]);
    }
    const sorted = [];
    const walker = entries[0].el.ownerDocument.createTreeWalker(container, 1);
    let budget = count2 * walkPerEntry;
    for (let node = container; node && budget--; node = walker.nextNode()) {
      const entry = byElement.get(node);
      if (entry && sorted.push(entry) === count2) {
        return sorted;
      }
    }
  }
  return entries.sort((a, b) => documentOrder(a.el, b.el));
}
function createOrder() {
  const entries = /* @__PURE__ */ new Map();
  let order;
  let joined = [];
  let left = false;
  let moves2;
  const watched = /* @__PURE__ */ new Set();
  const current = (entry) => entries.get(entry.key) === entry;
  function watch(added, list) {
    moves2 ??= new MutationObserver(() => order = void 0);
    const last = list[list.length - 1]?.el;
    for (const { el } of added) {
      for (let node = el.parentNode; node && !watched.has(node); node = node.parentNode) {
        watched.add(node);
        moves2.observe(node, { childList: true });
        if (node.contains(last)) {
          break;
        }
      }
    }
  }
  function sorted() {
    const connected = [];
    for (const entry of entries.values()) {
      if (entry.el.isConnected) {
        connected.push(entry);
      }
    }
    const list = inDocumentOrder(connected);
    if (list.length < entries.size) {
      return list;
    }
    if (typeof MutationObserver !== "undefined") {
      moves2?.disconnect();
      watched.clear();
      watch(list, list);
    }
    return order = list;
  }
  function updated(kept) {
    const added = joined.filter(current);
    if (added.some((entry) => !entry.el.isConnected)) {
      return;
    }
    const list = kept.filter(current);
    if (added.length * Math.log2(list.length + 2) > list.length) {
      return;
    }
    for (const entry of added) {
      let low = 0;
      let high = list.length;
      while (low < high) {
        const middle = low + high >> 1;
        if (isAfter(list[middle].el, entry.el)) {
          low = middle + 1;
        } else {
          high = middle;
        }
      }
      list.splice(low, 0, entry);
    }
    if (moves2) {
      watch(added, list);
    }
    return list;
  }
  return {
    /** The entries in the page, in document order. Shared until one is added, removed or moved. */
    list() {
      if (moves2?.takeRecords().length) {
        order = void 0;
      }
      if (order && (joined.length || left)) {
        order = updated(order);
      }
      joined = [];
      left = false;
      return order ?? sorted();
    },
    /** Adds an entry, or replaces the one with its key. Returns its removal. */
    add(entry) {
      if (order && entries.has(entry.key)) {
        left = true;
      }
      entries.set(entry.key, entry);
      if (order) {
        joined.push(entry);
      }
      return () => {
        if (!current(entry)) {
          return;
        }
        entries.delete(entry.key);
        left = true;
        if (!entries.size) {
          moves2?.disconnect();
          watched.clear();
          order = void 0;
        }
      };
    },
    get: (key) => entries.get(key),
    size: () => entries.size
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/item-key.js
function itemKey(value, itemToValue) {
  if (value === null || value === void 0) {
    return "";
  }
  if (itemToValue) {
    return itemToValue(value);
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "object") {
    const own = value.value ?? value.id;
    if (own !== void 0 && own !== null && typeof own !== "object") {
      return String(own);
    }
  }
  return String(value);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/details.js
var dismissReasons = [
  "escape-key",
  "outside-press",
  "focus-out",
  "window-blur",
  "back",
  "swipe"
];
function isDismissal(reason) {
  return dismissReasons.includes(reason);
}
var programmaticReasons = /* @__PURE__ */ new Set([
  "image-load",
  "image-error",
  "imperative",
  "item-removed",
  "unmount",
  "reset",
  "restore",
  "timeout",
  "resize",
  "page-hide"
]);
var cause;
var actingFor;
function resolveSource(reason, eventSource) {
  if (cause === "agent") {
    return actingFor ?? cause;
  }
  if (programmaticReasons.has(reason)) {
    return "programmatic";
  }
  if (eventSource) {
    const source = eventSource();
    return source === "programmatic" && cause ? cause : source;
  }
  return cause ?? "programmatic";
}
function withSource(source, run) {
  const outer = cause;
  cause = source;
  try {
    return run();
  } finally {
    cause = outer;
  }
}
function createDetails(given, source, cancelable = true) {
  if (!cancelable) {
    return { ...given, source };
  }
  let canceled = false;
  return {
    ...given,
    source,
    cancel: () => {
      canceled = true;
    },
    get canceled() {
      return canceled;
    }
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/after-bind.js
var pending = /* @__PURE__ */ new Set();
var scheduled2 = false;
function afterBind(write) {
  pending.add(write);
  if (!scheduled2) {
    scheduled2 = true;
    queueMicrotask(runBindWrites);
  }
}
function runBindWrites() {
  scheduled2 = false;
  try {
    for (const write of pending) {
      pending.delete(write);
      write();
    }
  } finally {
    if (pending.size && !scheduled2) {
      scheduled2 = true;
      queueMicrotask(runBindWrites);
    }
  }
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/button-keys.js
var isField = (el) => ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || !!el.isContentEditable;
var pressesItself = (el, key) => el.tagName === "BUTTON" || isField(el) || el.matches("a[href]") && (key === "Enter" || el.getAttribute("role") !== "button");
function keyClick(event, el) {
  const click = () => typeof el.click === "function" ? el.click() : el.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true })
  );
  if (trusted(event)) {
    withSource("keyboard", click);
  } else {
    click();
  }
}
function buttonKeydown(event, el) {
  if (event.target !== el || pressesItself(el, event.key)) {
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    if (!event.repeat) {
      keyClick(event, el);
    }
  } else if (event.key === " ") {
    event.preventDefault();
  }
}
function buttonKeyup(event, el) {
  if (event.target === el && event.key === " " && !pressesItself(el, " ")) {
    keyClick(event, el);
  }
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/button-type.js
function isButtonType(type) {
  return type === "button" || type === "submit" || type === "reset";
}
function takesButtonType(localName) {
  return localName === "button" || localName === "input" || localName.includes("-");
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/part.js
init_style();
init_events();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/store.js
var changedInPlace = /* @__PURE__ */ new WeakSet();
function sameValue(a, b) {
  if (Object.is(a, b)) {
    return true;
  }
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }
  if (changedInPlace.has(a) || changedInPlace.has(b)) {
    return false;
  }
  return a.every((item, index) => Object.is(item, b[index]));
}
var isPlainObject = (value) => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};
function sameSlotState(a, b) {
  return sameWithin(a, b, void 0);
}
function sameWithin(a, b, open) {
  if (Object.is(a, b)) {
    return true;
  }
  const arrays = Array.isArray(a) && Array.isArray(b);
  if (!arrays && !(isPlainObject(a) && isPlainObject(b))) {
    return false;
  }
  if (open) {
    for (let index = 0; index < open.length; index += 2) {
      if (open[index] === a && open[index + 1] === b) {
        return true;
      }
    }
  }
  const within = open ?? [];
  within.push(a, b);
  try {
    if (arrays) {
      const left2 = a;
      const right2 = b;
      if (left2.length !== right2.length || changedInPlace.has(left2) || changedInPlace.has(right2)) {
        return false;
      }
      for (let index = 0; index < left2.length; index++) {
        if (!sameWithin(left2[index], right2[index], within)) {
          return false;
        }
      }
      return true;
    }
    const left = a;
    const right = b;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) {
      return false;
    }
    for (const key of keys) {
      if (!(key in right) || !sameWithin(left[key], right[key], within)) {
        return false;
      }
    }
    return true;
  } finally {
    within.length -= 2;
  }
}
function createStore(initial, live2) {
  let state = initial;
  let followed3;
  let merged;
  let reading = false;
  let viewed2;
  const listeners = /* @__PURE__ */ new Set();
  const skipping = /* @__PURE__ */ new Map();
  let fanout;
  const meta = {
    state: initial,
    renders: 0,
    writes: 0,
    touch: () => notify2([], state, false, false),
    skipping
  };
  const store = {
    get() {
      return viewed2 ?? withFollowed();
    },
    // `delivered` marks keys `follow` already delivers, which parts that read
    // them through the framework skip.
    set(patch, delivered = false) {
      if (followed3 && !delivered && !reading) {
        const over = withFollowed();
        if (over !== state) {
          const rest = { ...over };
          for (const key in patch) {
            delete rest[key];
          }
          store.set(rest, true);
        }
      }
      let changed2;
      for (const key in patch) {
        if (!sameValue(state[key], patch[key])) {
          ;
          (changed2 ??= []).push(key);
        }
      }
      if (!changed2) {
        return;
      }
      const previous = state;
      state = { ...state, ...patch };
      meta.state = state;
      let liveOnly = live2.length > 0;
      if (liveOnly) {
        for (let index = 0; index < changed2.length; index++) {
          if (!live2.includes(changed2[index])) {
            liveOnly = false;
            break;
          }
        }
      }
      notify2(changed2, previous, liveOnly, delivered);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    // The listeners of parts that select values, which `kernel/selects.ts` installs once.
    setFanout(next2) {
      fanout = next2;
    },
    // Keys `get()` reads from `read` from now on, ahead of `set`, like a
    // framework's props it hands over from an effect. `read` gets the state
    // the store holds.
    follow(read) {
      followed3 = read;
    },
    // Runs `read` with `get()` returning `next`, for state derived from state
    // the store doesn't hold yet, like what the framework is rendering.
    view(next2, read) {
      const before = viewed2;
      viewed2 = next2;
      try {
        return read();
      } finally {
        viewed2 = before;
      }
    }
  };
  function withFollowed() {
    if (!followed3 || reading) {
      return state;
    }
    reading = true;
    let over;
    try {
      over = followed3(state);
    } finally {
      reading = false;
    }
    if (!over) {
      return state;
    }
    if (merged?.state === state && merged.over === over) {
      return merged.result;
    }
    let result = state;
    for (const key in over) {
      if (!sameValue(state[key], over[key])) {
        result = { ...state, ...over };
        break;
      }
    }
    merged = { state, over, result };
    return result;
  }
  function notify2(changed2, previous, liveOnly, delivered) {
    if (!liveOnly) {
      meta.renders++;
    }
    if (!delivered) {
      meta.writes++;
    }
    for (const listener of listeners) {
      listener(liveOnly, delivered, changed2);
    }
    for (const [skip, group] of skipping) {
      let notifyGroup = !changed2.length;
      if (!notifyGroup) {
        for (let index = 0; index < changed2.length; index++) {
          if (!Object.hasOwn(skip, changed2[index])) {
            notifyGroup = true;
            break;
          }
        }
      }
      if (notifyGroup) {
        for (const listener of group) {
          listener(liveOnly, delivered, changed2);
        }
      }
    }
    fanout?.(changed2, previous, liveOnly, delivered);
  }
  held.set(store, meta);
  return store;
}
var held = /* @__PURE__ */ new WeakMap();
function subscribeSkipping(store, skip, listener) {
  return join(held.get(store).skipping, skip, listener);
}
function join(groups, group, listener) {
  let members = groups.get(group);
  if (!members) {
    groups.set(group, members = /* @__PURE__ */ new Set());
  }
  members.add(listener);
  return () => {
    members.delete(listener);
    if (!members.size && groups.get(group) === members) {
      groups.delete(group);
    }
  };
}
var heldState = (store) => held.get(store).state;
var renders = (store) => held.get(store).renders;
var standFor = (owner2, store) => {
  held.set(owner2, held.get(store));
};
var touch = (store) => held.get(store).touch();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/selects.js
var isReader = (values) => typeof values === "object" && values !== null && !Array.isArray(values);
var narrowedStores = /* @__PURE__ */ new WeakMap();
function narrowedOf(store) {
  const found2 = narrowedStores.get(store);
  if (found2) {
    return found2;
  }
  const narrowed = {
    selectors: /* @__PURE__ */ new Map(),
    selecting: /* @__PURE__ */ new Map()
  };
  narrowedStores.set(store, narrowed);
  store.setFanout((changed2, previous, liveOnly, delivered) => {
    const state = store.get();
    const keys = changed2;
    let activeSelectors;
    const notify2 = (value) => {
      const selector = activeSelectors?.get(String(value));
      if (typeof selector === "function") {
        selector(liveOnly, delivered, keys);
      } else if (selector) {
        for (const listener of selector) {
          listener(liveOnly, delivered, keys);
        }
      }
    };
    for (let index = 0; index < changed2.length; index++) {
      const key = changed2[index];
      const movers = narrowed.selecting.get(key);
      if (!movers) {
        continue;
      }
      activeSelectors = narrowed.selectors.get(key);
      const before = previous[key];
      for (const [moved, { naming }] of movers) {
        if (moved(before, state[key], notify2) === true) {
          for (const listener of naming) {
            listener(liveOnly, delivered, keys);
          }
        }
      }
    }
  });
  return narrowed;
}
function encodeSelected(value) {
  if (typeof value === "string") {
    return `s${value.length}:${value}`;
  }
  if (typeof value === "number") {
    return `n:${value}`;
  }
  if (typeof value === "boolean") {
    return value ? "t" : "f";
  }
  if (value === null) {
    return "0";
  }
  if (value === void 0) {
    return "u";
  }
  return `o:${String(value)}`;
}
function selects(reads2) {
  const narrowing = Object.entries(reads2).filter(
    ([, values]) => isReader(values) || typeof values === "function" || values.length > 0
  );
  const valuesOf2 = (values, partView) => isReader(values) ? values.values(partView) : typeof values === "function" ? values(partView) : values;
  const moverOf = (key) => {
    const reader = reads2[key];
    return isReader(reader) ? reader.moved : eachMoved;
  };
  const formatValues = (values) => {
    let out = `${values.length}:`;
    for (let index = 0; index < values.length; index++) {
      if (index) {
        out += ",";
      }
      out += encodeSelected(values[index]);
    }
    return out;
  };
  const staticKey = !narrowing.length ? "" : narrowing.every(([, values]) => Array.isArray(values)) ? narrowing.map(
    ([key, values]) => `${String(key)}=${formatValues(values)}`
  ).join("|") : void 0;
  return {
    /**
     * The values a part reads `key` by, an empty list for a key it never
     * reads, or nothing for a key it reads whole: one it doesn't list, or one
     * read by name, since only its reader knows what a change reaches.
     */
    reading(part, props, key) {
      const values = Object.hasOwn(reads2, key) ? reads2[key] : void 0;
      if (values === void 0 || isReader(values)) {
        return void 0;
      }
      const list = typeof values === "function" ? values(view(part, props)) : values;
      return list;
    },
    /** The values a part selects on, which it subscribes again for when they change. */
    selection(part, props) {
      if (staticKey !== void 0) {
        return staticKey;
      }
      const partView = view(part, props);
      let out = "";
      for (let index = 0; index < narrowing.length; index++) {
        const [key, source] = narrowing[index];
        if (index) {
          out += "|";
        }
        out += `${String(key)}=${formatValues(valuesOf2(source, partView))}`;
      }
      return out;
    },
    /**
     * Runs `listener` when a change can affect the part: a key it selects on
     * took or left one of its values, or any other key changed. Every part of
     * the slot skips the listed keys as one group.
     */
    subscribe(part, listener, props) {
      const { store } = part;
      const leaveSkipping = subscribeSkipping(store, reads2, listener);
      if (!narrowing.length) {
        return leaveSkipping;
      }
      const narrowed = narrowedOf(store);
      const partView = view(part, props);
      const joined = [];
      for (let index = 0; index < narrowing.length; index++) {
        const [key, source] = narrowing[index];
        const values = valuesOf2(source, partView);
        const moved = moverOf(key);
        joined.push([key, values, moved]);
        for (let i = 0; i < values.length; i++) {
          enter(narrowed, key, values[i], listener, moved);
        }
        if (moved !== eachMoved) {
          hold(narrowed, key, moved, listener);
        }
      }
      let subscribed = true;
      return () => {
        if (!subscribed) {
          return;
        }
        subscribed = false;
        leaveSkipping();
        for (let index = 0; index < joined.length; index++) {
          const [key, values, moved] = joined[index];
          for (let i = 0; i < values.length; i++) {
            leave(narrowed, key, values[i], listener, moved);
          }
          if (moved !== eachMoved) {
            release2(narrowed, key, moved, listener);
          }
        }
      };
    }
  };
}
function enter(narrowed, key, value, listener, moved) {
  hold(narrowed, key, moved);
  let selectors = narrowed.selectors.get(key);
  if (!selectors) {
    narrowed.selectors.set(key, selectors = /* @__PURE__ */ new Map());
  }
  const name = String(value);
  const selector = selectors.get(name);
  if (!selector) {
    selectors.set(name, listener);
  } else if (typeof selector === "function") {
    if (selector !== listener) {
      selectors.set(name, /* @__PURE__ */ new Set([selector, listener]));
    }
  } else {
    selector.add(listener);
  }
}
function leave(narrowed, key, value, listener, moved) {
  const selectors = narrowed.selectors.get(key);
  const name = String(value);
  const selector = selectors?.get(name);
  if (selector === listener) {
    selectors.delete(name);
  } else if (typeof selector === "object") {
    selector.delete(listener);
    if (!selector.size) {
      selectors.delete(name);
    }
  }
  if (selectors && !selectors.size) {
    narrowed.selectors.delete(key);
  }
  release2(narrowed, key, moved);
}
function hold({ selecting }, key, moved, reader) {
  let movers = selecting.get(key);
  if (!movers) {
    selecting.set(key, movers = /* @__PURE__ */ new Map());
  }
  let mover = movers.get(moved);
  if (!mover) {
    movers.set(moved, mover = { held: 0, naming: /* @__PURE__ */ new Set() });
  }
  mover.held++;
  if (reader) {
    mover.naming.add(reader);
  }
}
function release2({ selecting }, key, moved, reader) {
  const movers = selecting.get(key);
  const mover = movers?.get(moved);
  if (!movers || !mover) {
    return;
  }
  if (reader) {
    mover.naming.delete(reader);
  }
  if (--mover.held) {
    return;
  }
  movers.delete(moved);
  if (!movers.size) {
    selecting.delete(key);
  }
}
function eachMoved(before, after, notify2) {
  if (before == null) {
    before = emptyLike(after, before);
  } else if (after == null) {
    after = emptyLike(before, after);
  }
  if (isRecord(before) && isRecord(after)) {
    for (const name in before) {
      if (!Object.hasOwn(after, name) || !Object.is(before[name], after[name])) {
        notify2(name);
      }
    }
    for (const name in after) {
      if (!Object.hasOwn(before, name)) {
        notify2(name);
      }
    }
    return;
  }
  if (!Array.isArray(before) || !Array.isArray(after)) {
    notify2(before);
    notify2(after);
    return;
  }
  let start = 0;
  let end = 0;
  while (start < before.length && before[start] === after[start]) {
    start++;
  }
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) {
    end++;
  }
  for (let index = start; index < before.length - end; index++) {
    notify2(before[index]);
  }
  for (let index = start; index < after.length - end; index++) {
    notify2(after[index]);
  }
}
var isRecord = (value) => !!value && Object.getPrototypeOf(value) === Object.prototype;
var noItems = [];
var noEntries = {};
var emptyLike = (other, missing) => Array.isArray(other) ? noItems : isRecord(other) ? noEntries : missing;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/part.js
var emptyState = Object.freeze({});
var emptyAttrs = Object.freeze({});
var emptyHandlers = Object.freeze({});
var viewed = /* @__PURE__ */ Symbol();
var ownerOf = (part) => part.owner;
var definitionOf = (part) => ownerOf(part).slots[part.slot];
var AsleepPart = class {
  slot;
  key;
  mapKey;
  id;
  store;
  props;
  el = void 0;
  owner;
  leases = 0;
  constructor(slot, key, mapKey, id, store, props, owner2) {
    this.slot = slot;
    this.key = key;
    this.mapKey = mapKey;
    this.id = id;
    this.store = store;
    this.props = props;
    this.owner = owner2;
  }
  get api() {
    return this.owner.api;
  }
};
var AsleepView = class {
  id;
  key;
  props;
  [viewed];
  constructor(part, props) {
    this.id = part.id;
    this.key = part.key;
    this.props = props;
    this[viewed] = part;
  }
  get api() {
    return awake(this[viewed]);
  }
};
var AsleepContext = class {
  el;
  id;
  key;
  props;
  store;
  #part;
  constructor(part, props) {
    this.el = part.el;
    this.id = part.id;
    this.key = part.key;
    this.props = props;
    this.store = part.store;
    this.#part = part;
  }
  get api() {
    return awake(this.#part);
  }
};
function view(part, props) {
  const kept = part;
  if (kept.owner.sleeping) {
    return new AsleepView(kept, props);
  }
  const cached = kept.view;
  if (cached && cached.props === props && cached.api === part.api) {
    return cached;
  }
  const next2 = { id: part.id, key: part.key, props, api: part.api };
  if (props === part.props) {
    kept.view = next2;
  }
  return next2;
}
var context = (part, props = part.props) => ownerOf(part).sleeping ? new AsleepContext(part, props) : {
  el: part.el,
  id: part.id,
  key: part.key,
  props,
  store: part.store,
  api: part.api
};
function lease(part) {
  if (part.dropped && !part.owner.parts.has(part.mapKey)) {
    enlist(part);
    part.dropped = false;
  }
  part.leases++;
  let held22 = true;
  return () => {
    if (!held22) {
      return;
    }
    held22 = false;
    if (--part.leases) {
      return;
    }
    const { owner: owner2 } = part;
    if (!owner2.released) {
      owner2.released = [part];
      queueMicrotask(() => sweep(owner2));
    } else {
      owner2.released.push(part);
    }
  };
}
function provisional(part) {
  const { owner: owner2 } = part;
  if (!owner2.released) {
    owner2.released = [part];
    queueMicrotask(() => sweep(owner2));
  } else {
    owner2.released.push(part);
  }
}
function sweep(owner2) {
  const released = owner2.released;
  if (!released) {
    return;
  }
  owner2.released = void 0;
  for (let index = 0; index < released.length; index++) {
    const part = released[index];
    if (!part.leases && owner2.parts.get(part.mapKey) === part) {
      owner2.parts.delete(part.mapKey);
      const slot = owner2.keyed.get(part.slot);
      if (slot === part) {
        owner2.keyed.delete(part.slot);
      } else if (slot instanceof Map && slot.get(part.key) === part) {
        slot.delete(part.key);
      }
      part.dropped = true;
    }
  }
}
function ordered(owner2) {
  const { parts } = owner2;
  if (owner2.unordered) {
    owner2.unordered = false;
    let last = 0;
    let sorted = true;
    for (const part of parts.values()) {
      if (part.rank < last) {
        sorted = false;
        break;
      }
      last = part.rank;
    }
    if (!sorted) {
      const all = [...parts.values()].sort((a, b) => a.rank - b.rank);
      parts.clear();
      for (const part of all) {
        parts.set(part.mapKey, part);
      }
    }
  }
  return parts;
}
function enlist(part) {
  const { owner: owner2 } = part;
  const { parts, keyed } = owner2;
  part.rank = ++owner2.rank;
  parts.set(part.mapKey, part);
  const slot = keyed.get(part.slot);
  if (!slot) {
    keyed.set(part.slot, part);
  } else if (slot instanceof Map) {
    slot.set(part.key, part);
  } else if (slot.key === part.key) {
    keyed.set(part.slot, part);
  } else {
    const map = /* @__PURE__ */ new Map();
    map.set(slot.key, slot);
    map.set(part.key, part);
    keyed.set(part.slot, map);
  }
}
function attrs(part, props = part.props, state = part.store.get()) {
  const owner2 = ownerOf(part);
  const definition = owner2.slots[part.slot];
  const declared = definition.role;
  const context2 = definition.attrs || typeof declared === "function" || dev && definition.live ? view(part, props) : void 0;
  const own = definition.attrs?.(state, context2);
  const role = typeof declared === "function" ? declared(state, context2) : declared;
  if (dev) {
    checkRole(
      definition,
      part.slot,
      own,
      role,
      { component: owner2.label, id: part.id },
      definition.live?.read(state, context2)
    );
  }
  if (own) {
    const known = slotFlags.get(definition);
    if (known === void 0) {
      slotFlags.set(definition, flagsIn(own));
    } else {
      const flags = known | flagsIn(own);
      if (flags !== known) {
        slotFlags.set(definition, flags);
      }
    }
  }
  const authored = props.id;
  part.made = authored === void 0 || own?.id !== authored ? own?.id ?? null : void 0;
  const dataSlot = owner2.slotNames[part.slot] ?? (owner2.slotNames[part.slot] = part.slot === "root" ? owner2.name : `${owner2.name}-${part.slot}`);
  const result = declared === void 0 ? { "data-slot": dataSlot, ...own } : { "data-slot": dataSlot, role, ...own };
  if (declared !== void 0) {
    result.role = role;
  }
  if (part.el?.localName && isButtonType(result.type) && !takesButtonType(part.el.localName)) {
    result.type = void 0;
  }
  return aliased(part, result);
}
var authorOwned = /* @__PURE__ */ new Set([
  "aria-label",
  "aria-labelledby",
  "aria-description",
  "aria-roledescription",
  "aria-valuetext",
  "title",
  "autocomplete",
  "autocapitalize",
  "autocorrect",
  "spellcheck",
  "inputmode",
  "enterkeyhint"
]);
function yieldToAuthor(attrs2, given, valueOf) {
  let result;
  for (const name in attrs2) {
    if (attrs2[name] !== void 0 && authorOwned.has(name) && given(name)) {
      ;
      (result ??= { ...attrs2 })[name] = void 0;
    }
  }
  if (madeLabel(attrs2["aria-labelledby"]) && given("aria-label") && (!valueOf || names2(valueOf("aria-label")))) {
    ;
    (result ??= { ...attrs2 })["aria-labelledby"] = void 0;
  }
  return result ?? attrs2;
}
var names2 = (label) => typeof label !== "string" || label.trim() !== "";
var madeLabel = (value) => typeof value === "string" && value.split(/\s+/).every((id) => id.startsWith("ui-sdk-"));
function present(part, props = part.props, state = part.store.get()) {
  const read = definitionOf(part).present;
  return read ? read(state, view(part, props)) : true;
}
function conditional(part) {
  return definitionOf(part).present !== void 0;
}
function liveAttrs(part, props = part.props) {
  const read = definitionOf(part).live;
  return read ? aliased(
    part,
    read.read(part.store.get(), view(part, props))
  ) : emptyAttrs;
}
var selectedKeys = (part, props = part.props) => definitionOf(part).selects?.selection(part, props) ?? "";
var skipNone = {};
function subscribe(part, listener, props = part.props) {
  const narrowed = definitionOf(part).selects;
  const unlease = lease(part);
  const unsubscribe = narrowed ? narrowed.subscribe(part, listener, props) : subscribeSkipping(part.store, skipNone, listener);
  return () => {
    unlease();
    unsubscribe();
  };
}
function handlers(part) {
  const kept = part;
  const definition = definitionOf(part);
  if (kept.handlersFor === definition && kept.handlers) {
    return kept.handlers;
  }
  const { on: events, press: activate } = definition;
  const button = canBeButton(definition);
  if (!events && typeof activate !== "function" && !button) {
    kept.handlersFor = definition;
    return kept.handlers = emptyHandlers;
  }
  const result = {};
  for (const type in events) {
    const handler = events[type];
    result[type] = (event) => {
      if (event.defaultPrevented || ignoredKey(event)) {
        return;
      }
      handler(event, context(part));
    };
  }
  if (typeof activate === "function") {
    result.click ??= (event) => {
      if (!event.defaultPrevented) {
        kept.owner.sleeping?.wake();
        activate(context(part), event);
      }
    };
  }
  if (button) {
    pressByKey(kept, result);
  }
  kept.handlersFor = definition;
  return kept.handlers = result;
}
var canBeButton = (definition) => definition.role === "button" || !!definition.roles?.includes("button") || definition.role === void 0 && typeof definition.press === "function";
function pressByKey(part, result) {
  const { keydown, keyup } = result;
  const role = () => {
    const declared = definitionOf(part).role;
    return typeof declared === "function" ? declared(part.store.get(), view(part, part.props)) : declared ?? part.el?.getAttribute("role");
  };
  const button = (event) => event.target === part.el && !ignoredKey(event) && role() === "button";
  let spaceDown = false;
  result.keydown = (event) => {
    keydown?.(event);
    const handled = event.defaultPrevented || !button(event);
    if (event.key === " ") {
      spaceDown = !handled;
    }
    if (!handled) {
      buttonKeydown(event, part.el);
    }
  };
  result.keyup = (event) => {
    keyup?.(event);
    if (event.key !== " " || !spaceDown) {
      return;
    }
    spaceDown = false;
    if (!event.defaultPrevented && button(event)) {
      buttonKeyup(event, part.el);
    }
  };
}
function firstAsleep(view2, slot) {
  const part = view2[viewed];
  if (!part) {
    return void 0;
  }
  let first;
  for (const other of ordered(part.owner).values()) {
    if (other.slot === slot) {
      if (other.el?.isConnected) {
        return other.key;
      }
      first ??= other.key;
    }
  }
  return first;
}
var partsOf = (part) => ordered(ownerOf(part)).values();
function nextAsleep(part, slot, except) {
  for (const other of ordered(ownerOf(part)).values()) {
    if (other.slot === slot && other.key !== except && other.el?.isConnected) {
      return other.key;
    }
  }
}
function propsAsleep(view2, slot) {
  const part = view2[viewed];
  if (!part) {
    return void 0;
  }
  let first;
  for (const other of ordered(part.owner).values()) {
    if (other.slot === slot) {
      if (other.el?.isConnected) {
        return other.props;
      }
      first ??= other.props;
    }
  }
  return first ?? {};
}
function propsRendered(part) {
  part.propsListeners?.forEach((listener) => listener());
}
function awake(part) {
  ownerOf(part).sleeping?.wake();
  return part.api;
}
function onProps(part, listener) {
  const listeners = part.propsListeners ??= /* @__PURE__ */ new Set();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
var canHide = 1;
var canMakeId = 2;
var writesButtonType = 4;
var flagsIn = (own) => ("hidden" in own ? canHide : 0) | ("id" in own ? canMakeId : 0) | (isButtonType(own.type) ? writesButtonType : 0);
function settleButtonType(part, el, host) {
  if (!takesButtonType(el.localName)) {
    const own = el.type;
    if (own === void 0 || isButtonType(own)) {
      el.removeAttribute("type");
    }
  } else if (host.by === "framework" && !el.hasAttribute("type")) {
    const type = attrs(part).type;
    if (type) {
      el.setAttribute("type", String(type));
    }
  }
}
var slotFlags = /* @__PURE__ */ new WeakMap();
var attachedSets = /* @__PURE__ */ new WeakMap();
function attachedSet(list) {
  let set = attachedSets.get(list);
  if (!set) {
    set = new Set(list);
    attachedSets.set(list, set);
  }
  return set;
}
function flagsOf(part) {
  const definition = definitionOf(part);
  let flags = slotFlags.get(definition);
  if (flags === void 0) {
    const own = definition.attrs?.(part.store.get(), view(part, part.props));
    flags = own ? flagsIn(own) : 0;
    slotFlags.set(definition, flags);
  }
  return flags;
}
function bind(part, el, host = { by: "core" }) {
  const kept = part;
  const { owner: owner2 } = kept;
  const listed = part.el ? kept : owner2.parts.get(kept.mapKey);
  if (!listed) {
    enlist(kept);
  } else if (!part.el && listed === kept && kept.rank !== owner2.rank) {
    kept.rank = ++owner2.rank;
    owner2.unordered = true;
  }
  const definition = definitionOf(part);
  if (dev) {
    checkShared(part, part.el, el);
    const { focus } = definition;
    checkFocus(
      typeof focus === "function" ? focus(part.store.get(), view(part, part.props)) : focus,
      part.slot,
      el,
      {
        component: owner2.label,
        id: part.id
      }
    );
  }
  const binding = {};
  part.el = el;
  kept.binding = binding;
  const cleanups = [lease(kept)];
  const flags = flagsOf(part);
  if (flags & writesButtonType && el.localName) {
    settleButtonType(part, el, host);
  }
  if (flags & canHide) {
    enforceHidden(el.ownerDocument);
  }
  if ((host.by === "core" || host.attaches !== "all") && (definition.on || typeof definition.press === "function" || canBeButton(definition))) {
    const attached = host.by === "framework" && host.attaches !== "all" ? attachedSet(host.attaches) : void 0;
    let needsAttach = host.by === "core";
    if (attached) {
      for (const type in definition.on) {
        if (!attached.has(type)) {
          needsAttach = true;
          break;
        }
      }
      if (!needsAttach && (typeof definition.press === "function" && !attached.has("click") || canBeButton(definition) && !(attached.has("keydown") && attached.has("keyup")))) {
        needsAttach = true;
      }
    }
    if (needsAttach) {
      const boundHandlers = handlers(part);
      for (const type in boundHandlers) {
        if (!attached || !attached.has(type)) {
          cleanups.push(
            on(
              el,
              type,
              boundHandlers[type]
            )
          );
        }
      }
    }
  }
  if (definition.live) {
    cleanups.push(definition.live.attach(part, el));
  }
  if (host.by === "framework" && definition.direct) {
    cleanups.push(definition.direct.attach(part, el));
  }
  const early4 = definition.asleep?.(el, part);
  if (early4) {
    cleanups.push(early4);
  }
  const { sleeping } = owner2;
  if (sleeping && definition.bind) {
    const late = () => {
      const cleanup = definition.bind?.(el, part);
      if (cleanup) {
        cleanups.push(cleanup);
      }
    };
    sleeping.binds.add(late);
    cleanups.push(() => sleeping.binds.delete(late));
  } else if (definition.bind) {
    const cleanup = definition.bind(el, part);
    if (cleanup) {
      cleanups.push(cleanup);
    }
  }
  if (flags & canMakeId && typeof MutationObserver !== "undefined") {
    cleanups.push(followId(kept, el));
  }
  return () => {
    for (let index = 0; index < cleanups.length; index++) {
      cleanups[index]();
    }
    if (kept.binding !== binding) {
      return;
    }
    part.el = kept.binding = void 0;
    if (kept.own !== void 0) {
      readIdLater(kept);
    }
  };
}
function checkShared(part, bound, el) {
  if (!part.key || !bound || bound === el) {
    return;
  }
  queueMicrotask(() => {
    if (part.el !== el || !bound.isConnected || !el.isConnected) {
      return;
    }
    const { parts, label } = ownerOf(part);
    for (const other of parts.values()) {
      if (other.el === bound) {
        return;
      }
    }
    warn(
      `two "${part.slot}" parts share the key "${part.key}". Give each an id or a unique value.`,
      {
        component: label,
        id: part.id
      }
    );
  });
}
var connect = (part, el) => definitionOf(part).connect?.(el) ?? (() => {
});
var references = [
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
  "for",
  "headers"
];
var madeId = (part) => definitionOf(part).attrs?.(
  part.store.get(),
  view(part, { ...part.props, id: void 0 })
).id;
function aliased(part, attrs2) {
  const { owner: owner2 } = part;
  if (!owner2.named?.size || !references.some((name) => attrs2[name])) {
    return attrs2;
  }
  const aliases = aliasesOf(owner2, part.store);
  if (!aliases.size) {
    return attrs2;
  }
  const result = { ...attrs2 };
  for (const name of references) {
    const ids = result[name];
    if (ids) {
      result[name] = ids.split(" ").map((id) => aliases.get(id) ?? id).join(" ");
    }
  }
  return result;
}
function aliasesOf(owner2, store) {
  const version = renders(store);
  if (owner2.aliases?.version === version) {
    return owner2.aliases.map;
  }
  const map = /* @__PURE__ */ new Map();
  for (const part of owner2.named) {
    const made = madeId(part);
    if (made !== void 0 && made !== part.own) {
      map.set(made, part.own);
    }
  }
  owner2.aliases = { version, map };
  return map;
}
function followId(part, el) {
  const id = idOf(el);
  if (part.own !== void 0 || id && id !== part.made) {
    readIdLater(part);
  }
  const existing = idParts.get(el);
  if (!existing) {
    idParts.set(el, part);
    watchIds().observe(el, idWatchOptions);
  } else if (existing instanceof Set) {
    existing.add(part);
  } else if (existing !== part) {
    idParts.set(el, /* @__PURE__ */ new Set([existing, part]));
  }
  idBound++;
  let active2 = true;
  return () => {
    if (!active2) {
      return;
    }
    active2 = false;
    const current = idParts.get(el);
    if (current === part) {
      idParts.delete(el);
    } else if (current instanceof Set) {
      current.delete(part);
      if (!current.size) {
        idParts.delete(el);
      }
    }
    if (!--idBound && idWatcher) {
      idWatcher.disconnect();
      idWatcher = void 0;
    }
  };
}
var idWatchOptions = { attributeFilter: ["id"] };
var idParts = /* @__PURE__ */ new WeakMap();
var idWatcher;
var idBound = 0;
function watchIds() {
  if (!idWatcher) {
    idWatcher = new MutationObserver((records) => {
      for (const { target } of records) {
        const entry = idParts.get(target);
        if (entry instanceof Set) {
          for (const part of entry) {
            readIdLater(part);
          }
        } else if (entry) {
          readIdLater(entry);
        }
      }
    });
  }
  return idWatcher;
}
function readIdLater(part) {
  const { owner: owner2 } = part;
  if (!owner2.unread) {
    owner2.unread = /* @__PURE__ */ new Set();
    afterBind(() => readIds(owner2, part.store));
  }
  owner2.unread.add(part);
}
function readIds(owner2, store) {
  const parts = owner2.unread;
  owner2.unread = void 0;
  let renamed = owner2.renamed === true;
  owner2.renamed = void 0;
  for (const part of parts) {
    renamed = rename(part, part.el && idOf(part.el)) || renamed;
  }
  if (renamed) {
    touch(store);
  }
}
function idOf(el) {
  const id = el.id;
  return id && typeof id === "object" ? el.getAttribute("id") : id;
}
function rename(part, id) {
  const made = madeId(part);
  const own = id && id !== made ? id : void 0;
  if (own === part.own) {
    return false;
  }
  const { owner: owner2 } = part;
  part.own = own;
  owner2.named ??= /* @__PURE__ */ new Set();
  if (own === void 0) {
    owner2.named.delete(part);
  } else {
    owner2.named.add(part);
  }
  owner2.aliases = void 0;
  return made !== void 0;
}
function ignoredKey(event) {
  return (event.type === "keydown" || event.type === "keyup") && (typeof event.key !== "string" || isComposing(event));
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/watchers.js
var watchers = {};
var earlier = /* @__PURE__ */ new Set();
var watchLater = /* @__PURE__ */ new WeakMap();
function watchWhileKept(instance, parts, definition, options) {
  whenKept(() => {
    let unwatch;
    let waiting;
    let entry;
    if (watchers.add) {
      unwatch = watchers.add(instance, parts, definition, options);
    } else if (typeof document !== "undefined") {
      earlier.add(waiting = new WeakRef(instance));
      entry = { parts, definition, options };
      watchLater.set(instance, entry);
      if (earlier.size % 1e3 === 0) {
        for (const old of earlier) {
          if (!old.deref()) {
            earlier.delete(old);
          }
        }
      }
    }
    return () => {
      ;
      (unwatch ?? entry?.unwatch)?.();
      unwatch = void 0;
      if (entry) {
        entry.unwatch = void 0;
      }
      if (waiting) {
        earlier.delete(waiting);
        waiting = void 0;
      }
    };
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/primitive.js
function definePrimitive(definition) {
  const slots = definition.slots((slot) => slot);
  const keyed = Object.values(slots).some(
    (slot) => Object.values(
      slot.props ?? {}
    ).some((spec) => (typeof spec === "object" ? spec.kind : spec) === "key")
  );
  const name = definition.name;
  const label = definition.label ?? name;
  const slotNames = {};
  for (const slot in slots) {
    slotNames[slot] = slot === "root" ? name : `${name}-${slot}`;
  }
  if (dev) {
    checkRoles(slots, { component: label });
  }
  const make = (initialOptions) => {
    let options = initialOptions;
    const id = initialOptions.id;
    const base = definition.state(options);
    const initialSynced = definition.sync?.(options);
    const initial = initialSynced ? { ...base, ...initialSynced } : base;
    const live2 = definition.live ?? noLive;
    const store = createStore(initial, live2);
    let destroys;
    let optionsListeners;
    const from = dev ? { component: label, id } : void 0;
    const controlled = dev ? (definition.controlled ?? ["open", "value", "checked"]).filter(
      (key) => key in store.get()
    ) : noControlled;
    const paired = dev && (definition.formField || definition.options && "form" in definition.options) ? controlled.filter((key) => key === "value" || key === "checked") : noControlled;
    if (dev) {
      checkControlled(from, controlled, options, paired);
    }
    const baseSlots = dev ? warnMissing(slots, from) : slots;
    let used;
    function use(feature) {
      if (used?.has(feature)) {
        return;
      }
      if (!used) {
        used = /* @__PURE__ */ new Set();
        owner2.slots = Object.create(baseSlots);
      }
      used.add(feature);
      Object.assign(owner2.slots, feature.slots);
      if (feature.extend || Object.values(feature.slots).some((slot) => !slot.asleep)) {
        wake();
        feature.extend?.(api);
      }
    }
    const owner2 = {
      name,
      label,
      slots: baseSlots,
      slotNames,
      parts: /* @__PURE__ */ new Map(),
      keyed: /* @__PURE__ */ new Map(),
      rank: 0
    };
    const { parts } = owner2;
    function keyOf(props = {}) {
      return props.id ?? (props.value == null ? "" : String(props.value));
    }
    let viewedParts;
    function part(slot, props = {}, rendering = false) {
      const key = keyOf(props);
      const entry = owner2.keyed.get(slot);
      let found2 = entry instanceof Map ? entry.get(key) : entry?.key === key ? entry : void 0;
      if (!found2) {
        const mapKey = `${slot}:${key}`;
        found2 = owner2.sleeping ? new AsleepPart(slot, key, mapKey, id, store, props, owner2) : {
          slot,
          key,
          mapKey,
          id,
          api,
          store,
          props,
          el: void 0,
          owner: owner2,
          leases: 0
        };
        enlist(found2);
        if (rendering) {
          provisional(found2);
        }
      } else if (rendering) {
        return found2;
      }
      found2.props = props;
      propsRendered(found2);
      return found2;
    }
    function element2(slot, key) {
      if (key === void 0) {
        for (const part2 of ordered(owner2).values()) {
          if (part2.slot === slot && part2.el?.isConnected) {
            return part2.el;
          }
        }
        return;
      }
      const el = parts.get(`${slot}:${key}`)?.el;
      return el?.isConnected ? el : void 0;
    }
    const context2 = {
      id,
      label,
      store,
      options: () => options,
      onOptions: (listener) => {
        ;
        (optionsListeners ??= []).push(listener);
      },
      onDestroy: (cleanup) => {
        ;
        (destroys ??= []).push(cleanup);
      },
      parts: () => ordered(owner2).values(),
      element: element2,
      props: (slot, key = "") => {
        const shown = viewedParts?.[slot];
        return shown && keyOf(shown) === key ? shown : parts.get(`${slot}:${key}`)?.props;
      }
    };
    let api = void 0;
    function build() {
      api = definition.api(context2);
      if (keyed) {
        const internal = api.internal ??= {};
        internal.keyOf ??= (value) => itemKey(value);
      }
      owner2.api = api;
      connectController(context2, api);
      if (dev) {
        for (const action of definition.agent?.actions ?? []) {
          if (typeof api[action] !== "function") {
            warn(
              `lists \`${action}\` in \`agent.actions\`, but its api has no such method.`,
              from
            );
          }
        }
      }
    }
    let waking = false;
    function wake() {
      const { sleeping } = owner2;
      if (!sleeping || waking) {
        return;
      }
      waking = true;
      extendLifecycle(instance, build);
      owner2.sleeping = void 0;
      for (const bind2 of [...sleeping.binds]) {
        bind2();
      }
    }
    if (definition.asleep?.(options)) {
      owner2.sleeping = { wake, binds: /* @__PURE__ */ new Set() };
    } else {
      build();
    }
    let handing = false;
    let following2 = false;
    let destroyed = false;
    const syncFrom = (options2, state) => withDerived(store, options2, definition.sync?.(options2), state);
    const instance = {
      // Type-only. Lets adapters read slot props, state and api types.
      types: void 0,
      name,
      id,
      get: store.get,
      subscribe: store.subscribe,
      get api() {
        wake();
        return api;
      },
      part,
      use,
      // The state `next` would make, or undefined when it makes none new, so
      // a framework can render a controlled value before it commits it. For a
      // render, live keys alone make none: parts hear them once it commits.
      preview(next2, rendering = false) {
        const synced = syncFrom({ ...next2, id }, store.get());
        const current = store.get();
        for (const key in synced) {
          if (rendering && live2.includes(key)) {
            continue;
          }
          if (!sameValue(current[key], synced[key])) {
            return { ...current, ...synced };
          }
        }
      },
      get derives() {
        return derives(store);
      },
      // Runs `read` with `get()` returning `state`, and the api reading the
      // parts in `around` with the props given there, so a framework that
      // renders a preview reads the api, like a list's items or a radio
      // group's value, from it too.
      view(state, read, around) {
        const outer = viewedParts;
        viewedParts = around;
        try {
          return store.view(state, read);
        } finally {
          viewedParts = outer;
        }
      },
      setOptions(next2) {
        const held5 = heldState(store);
        const arriving = next2.id === id ? next2 : { ...next2, id };
        const shown = dev && following2 ? syncFrom(arriving, held5) : void 0;
        options = arriving;
        if (dev) {
          checkControlled(from, controlled, options, paired);
        }
        if (owner2.sleeping && !definition.asleep(options)) {
          wake();
        }
        const synced = syncFrom(options, held5);
        if (dev && shown) {
          const torn = tornKeys(shown, synced, held5);
          if (torn.length) {
            emit({ type: "relay", ...from, keys: torn });
          }
        }
        let source;
        handing = true;
        handingOver++;
        try {
          if (optionsListeners) {
            for (const listener of optionsListeners) {
              source = listener(options, synced) ?? source;
            }
          }
          const landing = heldState(store) === held5 ? synced : syncFrom(options, heldState(store));
          if (landing) {
            withSource(source, () => store.set(landing, true));
          }
        } finally {
          handing = false;
          handingOver--;
        }
      },
      // The state a new instance with `next` would start at. The web adapter
      // reads a form reset's defaults from it when properties set before
      // connecting started an element elsewhere.
      startState: (next2) => definition.state({ ...next2, id }),
      // Reads the keys `sync` makes from `current`, a framework's props, from
      // now on: state has them the moment the props change, before
      // `setOptions` hands them over from an effect, and parts the framework
      // renders read them through it rather than hear the store. Pass the same
      // object while the props stay the same. Returns a read of what `sync`
      // makes of them. Given the options an earlier read had as `before`, it
      // reads what those make of the same state, so a framework tells what
      // the props changed from what state did.
      follow(current) {
        following2 = true;
        let last;
        let synced;
        const read = (state = heldState(store), before) => {
          if (before) {
            return syncFrom({ ...before, id }, state);
          }
          if (destroyed) {
            return synced;
          }
          const options2 = current();
          if (last?.options !== options2 || last.state !== state) {
            const next2 = syncFrom({ ...options2, id }, state);
            synced = last?.options === options2 ? keepLanded(state, synced, next2) : next2;
            last = { options: options2, state };
          }
          return synced;
        };
        store.follow(read);
        if (dev) {
          store.subscribe((_, delivered, keys) => {
            if (handing && !delivered && !isMeasuring()) {
              emit({ type: "relay", ...from, keys: [...keys] });
            }
          });
        }
        return read;
      },
      // The instance left the page. Stops what it started outside itself for
      // good, then runs its `onDestroy` callbacks, which settle what waits on
      // it, like a popup's pending `open()`. Adapters call it once the
      // component unmounts, and a second call does nothing.
      destroy() {
        if (destroyed) {
          return;
        }
        destroyed = true;
        discard(instance);
        if (destroys) {
          whileDestroying(() => {
            for (let index = 0; index < destroys.length; index++) {
              destroys[index]();
            }
          });
        }
        if (dev) {
          emit({ type: "instance", action: "destroy", ...from, controlled });
        }
      }
    };
    standFor(instance, store);
    watchWhileKept(instance, parts, definition, context2.options);
    if (dev) {
      emit({ type: "instance", action: "create", ...from, controlled });
    }
    return instance;
  };
  const create = (initialOptions) => withLifecycle(() => make(initialOptions));
  Object.defineProperty(create, "name", { value: name });
  return Object.assign(create, {
    options: definition.options,
    slots
  });
}
function tornKeys(shown, landed, held5) {
  const before = shown;
  const after = landed ?? {};
  const base = held5;
  const keys = /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(
    (key) => !sameValue(
      key in before ? before[key] : base[key],
      key in after ? after[key] : base[key]
    )
  );
}
var noLive = [];
var noControlled = [];
var schemas = /* @__PURE__ */ new WeakMap();
function schemaOf(primitive) {
  let schema = schemas.get(primitive);
  if (!schema) {
    const { options, slots = {} } = primitive;
    schema = {
      options: { debug: "boolean", ...options },
      slots: Object.fromEntries(
        Object.entries(slots).map(([slot, def]) => [
          slot,
          def.props ?? {}
        ])
      )
    };
    schemas.set(primitive, schema);
  }
  return schema;
}
var handingOver = 0;
var isHandingOver = () => handingOver > 0;
var renderVersion = (instance) => renders(instance);
function keepLanded(state, delivered, next2) {
  if (!delivered || !next2) {
    return next2;
  }
  let result = next2;
  for (const key in next2) {
    if (state[key] !== next2[key] && state[key] === delivered[key] && sameSlotState(state[key], next2[key])) {
      if (result === next2) {
        result = { ...next2 };
      }
      result[key] = state[key];
    }
  }
  return result;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup.js
init_env();
init_style();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-behavior.js
var plain = {
  tab: "close",
  blur: "always",
  outsidePress: "pointerdown",
  shield: false,
  keepTrigger: true,
  focusOnMount: false,
  dismissOnFocusLoss: true,
  closeWatcher: false,
  blocking: false,
  movesFocus: true
};
var trapOrFlow = (modal) => modal.trapFocus ? "trap" : "flow";
var popupPresets = {
  // Tab closes it, like a native menu, and so does the window losing focus.
  menu: { ...plain, closeWatcher: true },
  // Like a native select: Tab closes it and focus moves on from the trigger.
  select: { ...plain, closeWatcher: true },
  // Focus stays in the input while the list is open, so Tab is the browser's.
  // The combobox closes the list itself when focus leaves its input.
  combobox: { ...plain, tab: "native", closeWatcher: true },
  // Part of the page's Tab order unless modal, and it stays open while you
  // switch windows, so work in it can continue.
  popover: { ...plain, tab: trapOrFlow, blur: "iframe", closeWatcher: true },
  // Waits for the user whatever has focus. A modal one shields the layers
  // beneath, holds focus from the start, keeps its trigger inert, pauses the
  // page's shortcuts and closes on Android's back. Outside presses count once
  // released, so a text selection dragged out of a field doesn't close it.
  dialog: {
    ...plain,
    tab: trapOrFlow,
    blur: "never",
    outsidePress: "click",
    shield: true,
    keepTrigger: false,
    focusOnMount: true,
    dismissOnFocusLoss: false,
    closeWatcher: true,
    blocking: (modal) => modal.inertAndLock
  },
  // Never takes focus and has nothing to Tab to, so the browser moves focus
  // past it. Escape and an outside press close it, and so does leaving the window.
  tooltip: { ...plain, tab: "native", movesFocus: false },
  // Part of the page's Tab order after its trigger, like a non-modal popover,
  // and focus leaving closes it. It's a passing preview, so leaving the window does too.
  hoverCard: { ...plain, tab: "flow" },
  // Site navigation: Tab flows from a trigger into its panel and on to the
  // next item, focus leaving the navigation closes it, and switching windows
  // leaves it as it was.
  navigationMenu: { ...plain, tab: "flow", blur: "never" }
};
function resolveBehavior(preset, overrides) {
  const behavior = { ...popupPresets[preset] };
  for (const key of Object.keys(plain)) {
    const value = overrides[key];
    if (value !== void 0) {
      Object.assign(behavior, { [key]: value });
    }
  }
  return behavior;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-elements.js
var registry = () => globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.popup-elements@1")] ??= /* @__PURE__ */ new WeakMap();
function registerPopupElement(el) {
  const elements2 = registry();
  elements2.set(el, (elements2.get(el) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) {
      return;
    }
    done = true;
    const count2 = (elements2.get(el) ?? 1) - 1;
    if (count2 > 0) {
      elements2.set(el, count2);
    } else {
      elements2.delete(el);
    }
  };
}
function inPopupElement(target) {
  const elements2 = registry();
  for (let node = target; node; node = node.parentNode ?? node.host ?? null) {
    if (elements2.has(node)) {
      return true;
    }
  }
  return false;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/frame-guards.js
init_events();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/focus/tabbable.js
var candidates = [
  "a[href]",
  "area[href]",
  "button",
  "input:not([type='hidden'])",
  "select",
  "textarea",
  "iframe",
  "summary",
  "audio[controls]",
  "video[controls]",
  "[contenteditable]:not([contenteditable='false'])",
  "[tabindex]"
].join(",");
function isTabbable(el) {
  if (!(el instanceof HTMLElement) || el.tabIndex < 0) {
    return false;
  }
  if (el.matches(":disabled") || el.closest("[inert]")) {
    return false;
  }
  const group = el.checked ? [] : radioGroup(el);
  if (group.some((radio) => radio.checked && isTabbable(radio))) {
    return false;
  }
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ visibilityProperty: true });
  }
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
}
function radioGroup(el) {
  if (!(el instanceof HTMLInputElement) || el.type !== "radio" || !el.name) {
    return [];
  }
  const scope = el.form ? Array.from(el.form.elements) : Array.from(
    el.getRootNode().querySelectorAll(
      `input[name="${CSS.escape(el.name)}"]`
    )
  );
  return scope.filter(
    (radio) => radio instanceof HTMLInputElement && radio.type === "radio" && radio.name === el.name && radio.form === el.form
  );
}
function tabbables(root) {
  return Array.from(root.querySelectorAll(candidates)).filter(isTabbable);
}
function composedTabbables(root) {
  const ordered2 = (scope) => [
    ...scope.filter((entry) => entry.index > 0).sort((a, b) => a.index - b.index),
    ...scope.filter((entry) => entry.index <= 0)
  ].flatMap((entry) => entry.stops);
  const walk = (nodes, scope) => {
    for (const el of nodes) {
      const index = el.hasAttribute("tabindex") ? el.tabIndex : 0;
      if (el.hasAttribute("inert") || el.shadowRoot && index < 0) {
        continue;
      }
      const stops2 = el.matches(candidates) && !el.shadowRoot?.delegatesFocus && isTabbable(el) ? [el] : [];
      const slotted = el instanceof HTMLSlotElement ? el.assignedElements() : [];
      if (el.shadowRoot || slotted.length) {
        const inner = [];
        walk(el.shadowRoot?.children ?? slotted, inner);
        scope.push({ index, stops: [...stops2, ...ordered2(inner)] });
      } else {
        scope.push({ index, stops: stops2 });
        walk(el.children, scope);
      }
    }
  };
  const top = [];
  walk(root.children, top);
  return top.flatMap((entry) => entry.stops);
}
function positiveTabStops(stops2, root) {
  const slotted = (el) => {
    for (let node = el; node && node !== root; node = node.parentElement) {
      if (node.assignedSlot) {
        return true;
      }
    }
    return false;
  };
  return stops2.filter((el) => el.tabIndex > 0 && !slotted(el)).sort((a, b) => a.tabIndex - b.tabIndex);
}
function nextTabbable(node, skip) {
  const doc = node.ownerDocument ?? document;
  return tabbables(doc.body).find(
    (el) => !el.contains(node) && !skip?.contains(el) && isAfter(node, el)
  );
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/frame-guards.js
var hidden = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;outline:none";
function guardFrames(popup, trapping) {
  const doc = popup.ownerDocument;
  let frame;
  let guards = [];
  const remove = () => {
    guards.forEach((guard2) => guard2.remove());
    guards = [];
    frame = void 0;
  };
  const guard = () => {
    const el = doc.createElement("span");
    el.tabIndex = 0;
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = hidden;
    return el;
  };
  const watch = () => {
    const active2 = doc.activeElement;
    if (guards.length || !trapping() || !(active2 instanceof HTMLIFrameElement) || !popup.contains(active2)) {
      return;
    }
    frame = active2;
    guards = [guard(), guard()];
    active2.before(guards[0]);
    active2.after(guards[1]);
  };
  const later2 = () => {
    watch();
    setTimeout(watch);
  };
  const offBlur = on(doc.defaultView ?? window, "blur", later2);
  const offFocusOut = on(doc, "focusout", later2);
  const offFocus = on(doc, "focusin", (event) => {
    const side = guards.indexOf(event.target);
    const from = frame;
    remove();
    if (side < 0 || !from) {
      return;
    }
    const stops2 = tabbables(popup);
    const step = side === 0 ? -1 : 1;
    const next2 = stops2.at((stops2.indexOf(from) + step) % stops2.length);
    (next2 ?? popup).focus({ preventScroll: true });
  });
  return () => {
    offBlur();
    offFocusOut();
    offFocus();
    remove();
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/motion/presence.js
init_style();
var pendingResets = /* @__PURE__ */ new WeakMap();
var starting = /* @__PURE__ */ new Map();
var changes = [];
var watcher;
function animateIn(el, done) {
  pendingResets.get(el)?.();
  if (entering.delete(el)) {
    el.setAttribute("data-starting-style", "");
    queueStart(el);
  } else {
    const running = el.getAnimations?.({ subtree: true }).filter(isTransition);
    el.setAttribute("data-starting-style", "");
    if (running?.every((animation) => targetOf(animation) !== el)) {
      finishAll(
        el.getAnimations({ subtree: true }).filter(
          (animation) => isTransition(animation) && !running.some((moving2) => continues(animation, moving2))
        )
      );
    }
  }
  let stopWaiting;
  let timer;
  const frame = requestAnimationFrame(
    () => timer = setTimeout(() => {
      el.removeAttribute("data-starting-style");
      if (done) {
        stopWaiting = whenFinished(el, done);
      }
    })
  );
  return () => {
    starting.delete(el);
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    stopWaiting?.();
    el.removeAttribute("data-starting-style");
  };
}
function queueStart(el) {
  const Observer = el.ownerDocument?.defaultView?.MutationObserver;
  if (!Observer) {
    return finishAll(startedIn(el, 0, /* @__PURE__ */ new Map()));
  }
  if (!starting.size) {
    queueMicrotask(jumpToStart);
  }
  watcher ??= new Observer((records) => changes.push(...records));
  record();
  watcher.observe(el, { attributes: true, childList: true, subtree: true });
  starting.set(el, changes.length);
}
function record() {
  changes.push(...watcher?.takeRecords() ?? []);
}
function changedAtNow() {
  record();
  const changedAt = /* @__PURE__ */ new Map();
  changes.forEach((change, index) => {
    const nodes = change.type === "attributes" ? [change.target] : change.addedNodes;
    nodes.forEach((node) => changedAt.set(node, index));
  });
  return changedAt;
}
function jumpToStart() {
  const changedAt = changedAtNow();
  watcher?.disconnect();
  watcher = void 0;
  const started = [...starting].map(
    ([el, since]) => startedIn(el, since, changedAt)
  );
  starting.clear();
  changes = [];
  started.forEach(finishAll);
}
function startedIn(el, since, changedAt) {
  return (el.getAnimations?.({ subtree: true }) ?? []).filter(
    (animation) => {
      let node = targetOf(animation);
      for (; node && node !== el; node = node.parentNode) {
        if ((changedAt.get(node) ?? -1) >= since) {
          return false;
        }
      }
      return isTransition(animation);
    }
  );
}
function finishAll(animations) {
  for (const animation of animations) {
    try {
      animation.finish();
    } catch {
    }
  }
}
function animateEntering(el, done) {
  entering.add(el);
  return animateIn(el, done);
}
var isTransition = (animation) => "transitionProperty" in animation;
var targetOf = (animation) => animation.effect?.target;
var continues = (animation, moving2) => targetOf(animation) === targetOf(moving2) && animation.transitionProperty === moving2.transitionProperty;
function seconds(value) {
  return value.split(",").map((part) => {
    const number = parseFloat(part) || 0;
    return part.trim().endsWith("ms") ? number / 1e3 : number;
  });
}
function longest(el) {
  return Math.max(
    durationOf(getComputedStyle(el)),
    durationOf(getComputedStyle(el, "::backdrop"))
  );
}
function durationOf(style) {
  const pairs = (durations, delays, iterations = "1") => {
    const d = seconds(durations);
    const l = seconds(delays);
    const n = iterations.split(",").map((part) => part.trim() === "infinite" ? 1 : parseFloat(part) || 1);
    return d.map(
      (duration, index) => (duration * (n[index % n.length] ?? 1) + (l[index % l.length] ?? 0)) * 1e3
    );
  };
  return Math.max(
    0,
    ...pairs(style.transitionDuration, style.transitionDelay),
    ...pairs(
      style.animationDuration,
      style.animationDelay,
      style.animationIterationCount
    )
  );
}
function remaining(animations) {
  let longestLeft = 0;
  for (const animation of animations) {
    const timing = animation.effect?.getComputedTiming();
    const end = Number(timing?.endTime);
    if (!timing || !Number.isFinite(end)) {
      continue;
    }
    const left = end - (Number(timing.localTime) || 0);
    longestLeft = Math.max(longestLeft, left + (isHeld(animation) ? held2 : 0));
  }
  return longestLeft;
}
var held2 = 1e3;
var isHeld = (animation) => animation.playState === "paused" && animation.startTime === null && !Number(animation.currentTime);
var onClock = (animation) => !animation.timeline || !("source" in animation.timeline);
var pausedBefore = (animation) => animation.playState === "paused" || animation.pending && Number(animation.currentTime) > 0;
var startsNow = (animation) => onClock(animation) && !pausedBefore(animation) && (animation.pending || typeof animation.startTime !== "number" || animation.startTime >= Number(animation.timeline?.currentTime ?? Infinity));
function whenFinished(el, done, holds2 = onClock) {
  let finished = false;
  const animations = el.getAnimations?.({ subtree: true }).filter(holds2) ?? [];
  const finish = () => {
    if (finished) {
      return;
    }
    finished = true;
    clearTimeout(timer);
    done();
  };
  const timer = animations.length ? setTimeout(finish, Math.max(longest(el), remaining(animations)) + 50) : void 0;
  if (!animations.length) {
    if (dev) {
      measured(finish);
    } else {
      finish();
    }
  } else {
    Promise.allSettled(animations.map((animation) => animation.finished)).then(
      finish
    );
  }
  return () => {
    finished = true;
    clearTimeout(timer);
  };
}
function writeOpen(el, open) {
  el.toggleAttribute("data-open", open);
  el.toggleAttribute("data-closed", !open);
}
function animateOutTogether(els, done) {
  let left = els.length;
  let animated = false;
  const settles = [];
  const stops2 = els.map(
    (el) => exit(el, (settle, moved) => {
      settles.push(settle);
      animated ||= moved;
      if (--left > 0) {
        return;
      }
      settles.forEach((settle2) => settle2(animated));
      done();
    })
  );
  return () => stops2.forEach((stop) => stop());
}
var exitAttrs = (exiting) => ({
  "data-ending-style": exiting ? "" : void 0
});
function exit(el, finished) {
  pendingResets.get(el)?.();
  const since = starting.get(el);
  if (since !== void 0) {
    starting.delete(el);
    finishAll(startedIn(el, since, changedAtNow()));
  }
  el.removeAttribute("data-starting-style");
  el.setAttribute("data-ending-style", "");
  const wasInert = el.hasAttribute("inert");
  if (!wasInert) {
    el.setAttribute("inert", "");
  }
  const Observer = el.ownerDocument?.defaultView?.MutationObserver;
  let written = false;
  const owner2 = Observer && new Observer(() => written = true);
  owner2?.observe(el, { attributeFilter: ["inert"] });
  let frame = 0;
  const reset = () => {
    cancelAnimationFrame(frame);
    pendingResets.delete(el);
    el.removeAttribute("data-ending-style");
    written ||= !!owner2?.takeRecords().length;
    owner2?.disconnect();
    if (!written) {
      el.toggleAttribute("inert", wasInert);
    }
  };
  const settle = (animated) => {
    if (!animated) {
      return reset();
    }
    pendingResets.set(el, reset);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(reset);
    });
  };
  let isAnimating = false;
  const stop = whenFinished(el, () => finished(settle, isAnimating), startsNow);
  isAnimating = true;
  return () => {
    stop();
    reset();
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/focus/keep-focus.js
var focusLost = (active2) => active2 === active2.ownerDocument.body || !active2.isConnected || active2.matches(":disabled") || composedClosest(active2, "[inert]") !== null || active2.checkVisibility?.({ visibilityProperty: true }) === false;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup.js
function modalTriple(modal) {
  return {
    consumeOutsidePress: modal === true || modal === "pointer",
    trapFocus: modal === true || modal === "trap-focus",
    inertAndLock: modal === true
  };
}
var openerBySource = {
  mouse: "pointer",
  pen: "pointer",
  touch: "touch",
  keyboard: "keyboard",
  virtual: "keyboard",
  programmatic: "imperative",
  agent: "imperative"
};
var openerOf = (event) => event ? openerBySource[sourceOf(event)] : "imperative";
var looking = /* @__PURE__ */ new Set();
function initialFocusPlan(opener) {
  if (opener === "initial" || opener === "hover") {
    return "none";
  }
  if (opener === "touch") {
    return "popup";
  }
  return "auto";
}
function outsidePressFocus(press2) {
  if (press2.focusable && !press2.consumed) {
    return false;
  }
  return press2.type === "pointerdown" ? "later" : true;
}
var selectableTypes = /* @__PURE__ */ new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password"
]);
function selectFilled(el) {
  if (el.localName === "input" && selectableTypes.has(el.type) && el.value && el.getAttribute("aria-expanded") !== "true") {
    ;
    el.select();
  }
}
function firstUsable(candidates2, usable2) {
  for (const candidate of candidates2) {
    const value = candidate();
    if (value && usable2(value)) {
      return value;
    }
  }
}
function deriveOpen(context2, keys, derive) {
  deriveFromOptions(
    context2,
    keys,
    (synced, state) => "open" in synced && synced.open !== state.open ? derive(!!synced.open, state) : void 0
  );
}
function popupTriggerAttrs(state, id, haspopup, key = "", first) {
  const active2 = state.trigger == null || state.trigger === key;
  const open = state.open && active2;
  const named2 = (state.trigger ?? first ?? key) === key;
  return {
    id: named2 ? `${id}-trigger` : void 0,
    "aria-haspopup": haspopup,
    "aria-expanded": String(open),
    "aria-controls": active2 && state.mounted ? `${id}-content` : void 0,
    ...openAttrs(open)
  };
}
function disabledTriggerAttrs(props) {
  const focusable = props.disabled && props.focusableWhenDisabled;
  return {
    disabled: props.disabled && !focusable ? "" : void 0,
    "aria-disabled": focusable ? "true" : void 0,
    "data-disabled": props.disabled ? "" : void 0
  };
}
function popupShownAttrs(state) {
  return {
    hidden: state.mounted ? void 0 : "",
    ...openAttrs(state.open),
    ...exitAttrs(!state.open && state.mounted)
  };
}
function popupContentAttrs(state, id) {
  return {
    id: `${id}-content`,
    tabindex: "-1",
    ...popupShownAttrs(state)
  };
}
var focusableSelector = "a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]";
function resolveTarget(target, root) {
  if (typeof target === "function") {
    return target() ?? void 0;
  }
  if (typeof target === "string") {
    return root.querySelector(target) ?? void 0;
  }
  return target;
}
function usable(el) {
  return el.isConnected && !composedClosest(el, "[inert]");
}
function readCaret(selection) {
  const range = selection.getRangeAt(0).cloneRange();
  const backward = !range.collapsed && selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
  return { range, backward };
}
function focusIsLost() {
  const active2 = activeElement();
  return !active2 || focusLost(active2);
}
function outsideBox(point, rect) {
  return point.x < rect.left || point.x > rect.right || point.y < rect.top || point.y > rect.bottom;
}
function focusedFrom(el) {
  return el.getRootNode().activeElement;
}
var resets = () => globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.popover-reset@2")] ??= /* @__PURE__ */ new WeakMap();
function resetPopoverStyles(doc, selectors) {
  let reset = resets().get(doc);
  if (!reset) {
    resets().set(doc, reset = { selectors: /* @__PURE__ */ new Set(), css: "" });
  }
  const known = reset.selectors;
  if (!selectors.every((selector) => known.has(selector))) {
    selectors.forEach((selector) => known.add(selector));
    const list = (all) => all.map((selector) => `${selector}[popover]`).join(", ");
    const covering = [...known].filter(
      (selector) => /-(backdrop|viewport)"\]$/.test(selector)
    );
    const cover = covering.length ? ` :where(${list(covering)}) { inset: 0 }` : "";
    reset.css = `@layer ui-sdk { :where(${list([...known])}) { inset: auto; width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: visible; color: inherit; background: none }${cover} }`;
  }
  if (reset.css) {
    writeStyle(doc, "ui-sdk-popover-reset", reset.css);
  }
}
var prepared = /* @__PURE__ */ new WeakSet();
function prepareReset(selectors) {
  if (!isBrowser || prepared.has(selectors)) {
    return;
  }
  prepared.add(selectors);
  ahead(() => {
    resetPopoverStyles(document, selectors);
    enforceHidden(document);
  });
}
var answering;
function watchClose(close) {
  const Watcher = globalThis.CloseWatcher;
  if (!Watcher || !/Android/.test(navigator.userAgent)) {
    return;
  }
  let watcher2;
  let stopped = false;
  const watch = () => {
    if (stopped) {
      return;
    }
    try {
      watcher2 = new Watcher();
    } catch {
      return;
    }
    let answered = false;
    watcher2.addEventListener("cancel", (event) => {
      const first = !answering;
      if (first) {
        const rewatch = answering = [];
        setTimeout(() => {
          answering = void 0;
          for (const watch2 of rewatch.reverse()) {
            watch2();
          }
        });
      }
      if (first && performance.now() - lastEscape() >= 100) {
        answered = true;
        if (close(event)) {
          event.preventDefault();
        }
      } else {
        event.preventDefault();
      }
    });
    watcher2.addEventListener("close", () => {
      if (!answered) {
        answering?.push(watch);
      }
    });
  };
  watch();
  return () => {
    stopped = true;
    watcher2?.destroy();
  };
}
var claimedFocus = /* @__PURE__ */ new WeakSet();
var layerParts = /* @__PURE__ */ new WeakMap();
var layerHosts = /* @__PURE__ */ new WeakMap();
var freezing = /* @__PURE__ */ new WeakSet();
var showsAgain = /* @__PURE__ */ new WeakMap();
function above(layer, modal) {
  for (let up = layer; up; up = up.parent) {
    if (up === modal || freezing.has(up) && (up.order ?? 0) > (modal.order ?? 0)) {
      return true;
    }
  }
  return false;
}
function createPopupLayer(options) {
  const behavior = resolveBehavior(options.preset, options);
  const tabMode = () => typeof behavior.tab === "function" ? behavior.tab(options.modal()) : behavior.tab;
  const { store } = options;
  let bound;
  let shown;
  let layer;
  let closedByPress = false;
  let stopExit;
  let releaseInert;
  let releaseWatcher;
  let opener = store.get().open ? "initial" : "imperative";
  let focusPending = behavior.focusOnMount && store.get().open;
  let enterPending = false;
  let openedOnPress = false;
  let openedByKey = false;
  let returnMode = true;
  let quiet2 = false;
  let before;
  let scrolled;
  let watching2;
  let tabbing = false;
  let caret;
  let openedWithoutTrigger = store.get().open;
  let upstream = () => void 0;
  let path = [];
  const returnTrigger = options.returnTrigger ?? options.trigger;
  let place2;
  let checkPlacement;
  let remodal;
  let observer;
  const complete = (open, closed2) => options.onOpenChangeComplete?.(open, closed2);
  const mountedAs = (open) => open || !!shown?.el && isBrowser;
  deriveOpen(
    { store },
    ["mounted"],
    (open) => mountedAs(open) === open ? { mounted: open } : void 0
  );
  function focusOutside(el) {
    const active2 = activeElement();
    if (!active2 || active2 === active2.ownerDocument.body) {
      return;
    }
    return el ? focusedBefore(active2, (node) => composedContains(el, node)) : active2;
  }
  function openedFrom(focused) {
    before = focused;
    const selection = focused?.isContentEditable ? focused.ownerDocument.getSelection() : null;
    caret = selection?.rangeCount && focused.contains(selection.anchorNode) ? readCaret(selection) : void 0;
    const openerLayer = before && findLayer(before);
    const openerTarget = openerLayer ? void 0 : lastClosed();
    upstream = openerLayer?.returnTarget ?? (() => openerTarget);
  }
  function recordScroll() {
    stopWatching();
    scrolled = void 0;
    if (!isBrowser || bound || !behavior.movesFocus) {
      return;
    }
    const positions = /* @__PURE__ */ new Map();
    const record2 = (from) => {
      let at = from;
      while (at && !positions.has(at)) {
        positions.set(at, [at.scrollTop, at.scrollLeft]);
        at = at.parentElement ?? at.getRootNode().host;
      }
    };
    record2(options.trigger() ?? document.scrollingElement);
    const watch = (container) => record2(
      container instanceof Element ? container : container.host
    );
    watching2 = { watch, stop: watchPortals(watch) };
    scrolled = positions;
  }
  function stopWatching() {
    watching2?.stop();
    watching2 = void 0;
  }
  let wasOpen = store.get().open;
  store.subscribe(() => {
    const { open } = store.get();
    if (open === wasOpen) {
      return;
    }
    wasOpen = open;
    if (open) {
      observer?.(true);
      options.onOpenChange?.(true);
      stopExit?.();
      stopExit = void 0;
      if (shown) {
        for (const part of [shown.el, shown.backdrop]) {
          if (part) {
            writeOpen(part, true);
          }
        }
      }
      const from2 = options.trigger();
      quiet2 = opener === "imperative" && !!from2 && looking.has(from2);
      focusPending = !quiet2;
      enterPending = true;
      returnMode = true;
      openedFrom(isBrowser ? focusOutside(bound?.el) : void 0);
      recordScroll();
      const trigger2 = returnTrigger();
      openedWithoutTrigger = opener === "imperative" || openedByKey && !!before && !findLayer(before) && !lastClosed() && !(trigger2 && composedContains(trigger2, before));
      const exiting2 = !!shown;
      store.set({ mounted: true });
      if (bound) {
        if (exiting2) {
          hide();
        }
        show();
      } else if (!isBrowser) {
        enterPending = false;
        complete(true);
      }
      return;
    }
    stopWatching();
    const mode = behavior.movesFocus && !quiet2 && returnMode;
    returnMode = true;
    focusPending = false;
    enterPending = false;
    opener = "imperative";
    openedByKey = false;
    const closed2 = observer?.(false);
    closedByPress = closed2?.reason === "outside-press";
    const el = shown?.el;
    if (layer) {
      markClosed(returnTarget());
    }
    const from = upstream;
    const range = caret;
    caret = void 0;
    if (!el || !isBrowser) {
      options.onOpenChange?.(false, closed2);
      store.set({ mounted: false });
      complete(false, closed2);
      return;
    }
    const active2 = activeElement();
    const trigger = options.trigger();
    const hadFocus = !active2 || active2 === el.ownerDocument.body || composedContains(el, active2) || !!layer && layerContains(layer, active2) && !(trigger && composedContains(trigger, active2));
    options.onOpenChange?.(false, closed2);
    bound?.config.onClose?.();
    const order = layerCount();
    const setting = options.finalFocus?.() ?? "trigger";
    const exiting = [el, ...shown?.backdrop ? [shown.backdrop] : []];
    exiting.forEach((target) => writeOpen(target, false));
    let ended = false;
    const stop = animateOutTogether(exiting, () => {
      ended = true;
      stopExit = void 0;
      store.set({ mounted: false });
      hide();
      complete(false, closed2);
    });
    if (!ended) {
      stopExit = stop;
    }
    releaseInert?.();
    releaseInert = void 0;
    releaseWatcher?.();
    releaseWatcher = void 0;
    if (!mode || !hadFocus) {
      return;
    }
    if (mode === true) {
      const back = (setting2) => {
        returnFocus(el, from, false, range, setting2);
        const target = activeElement();
        setTimeout(() => {
          if (target && !target.isConnected && focusIsLost() && !openedSince(order)) {
            returnFocus(el, from, false, void 0, setting2);
          }
        });
      };
      if (isHandingOver()) {
        queueMicrotask(() => {
          if (!openedSince(order)) {
            back(options.finalFocus?.() ?? setting);
          }
        });
      } else {
        back(setting);
      }
      return;
    }
    if (mode === "unless-moved") {
      queueMicrotask(() => {
        const now = activeElement();
        const moved = !!now && now !== el.ownerDocument.body && !composedContains(el, now);
        if (!moved && !openedSince(order)) {
          returnFocus(el, from, false, range, setting);
        }
      });
      return;
    }
    const settle = () => {
      off();
      clearTimeout(fallback);
      setTimeout(() => {
        const active22 = activeElement();
        if (!active22 || active22 === el.ownerDocument.body) {
          returnFocus(el, from, false, range, setting);
        }
      });
    };
    const off = on(window, "pointerup", settle, { capture: true });
    const fallback = setTimeout(settle, 1e3);
  });
  function returnChain(el, take, from = upstream, strict = false) {
    const inherited = () => from(take, strict);
    const nearby = () => neighbour(el, strict);
    return openedWithoutTrigger ? [() => before, inherited, returnTrigger, nearby, options.trigger] : [returnTrigger, () => before, inherited, nearby, options.trigger];
  }
  let resolving = false;
  function returnTarget(take = usable, strict = false) {
    if (resolving) {
      return;
    }
    resolving = true;
    try {
      return firstUsable(returnChain(shown?.el, take, upstream, strict), take);
    } finally {
      resolving = false;
    }
  }
  function neighbour(el, strict = false) {
    const trigger = path[0]?.node;
    if (trigger?.isConnected && !el?.contains(trigger)) {
      for (const node of [
        ...path.slice(1).map((step2) => step2.node),
        trigger.ownerDocument.body
      ]) {
        const list = tabbables(node).filter(
          (candidate) => !el?.contains(candidate)
        );
        const found2 = list.find(
          (candidate) => isAfter(trigger, candidate) && !trigger.contains(candidate)
        ) ?? list.filter((candidate) => isAfter(candidate, trigger)).pop();
        if (found2) {
          return found2;
        }
      }
      return;
    }
    const index = path.findIndex(
      (step2, i) => !step2.node.isConnected && path[i + 1]?.node.isConnected
    );
    if (index === -1) {
      return;
    }
    const step = path[index];
    const next2 = step.next?.deref();
    const previous = step.previous?.deref();
    const parent = path[index + 1].node;
    const inPlace = (sibling) => !!sibling?.isConnected && sibling.parentNode === parent;
    const closed2 = inPlace(next2) ? next2.previousElementSibling === (step.previous ? previous : null) : !step.next && (step.previous ? inPlace(previous) && !previous.nextElementSibling : !parent.firstElementChild);
    if (strict && !closed2) {
      return;
    }
    const from = (node, candidate) => node.contains(candidate) || isAfter(node, candidate);
    const after = inPlace(next2) ? (candidate) => from(next2, candidate) : inPlace(previous) ? (candidate) => isAfter(previous, candidate) && !previous.contains(candidate) : (candidate) => from(parent, candidate);
    for (const { node } of path.slice(index + 1)) {
      const list = tabbables(node).filter(
        (candidate) => !el?.contains(candidate)
      );
      const prior = inPlace(previous) ? list.filter(
        (candidate) => !from(previous, candidate) || previous.contains(candidate)
      ).pop() : void 0;
      const found2 = list.find(after) ?? prior ?? list[0];
      if (found2) {
        return found2;
      }
    }
  }
  function returnFocus(el, from, strict = false, range, setting = options.finalFocus?.() ?? "trigger") {
    if (setting === "none") {
      return;
    }
    const take = (target) => {
      if (!usable(target) || el.contains(target)) {
        return false;
      }
      const selection = target.ownerDocument.getSelection();
      const kept = range && target === before ? selection?.rangeCount && target.contains(selection.anchorNode) ? readCaret(selection) : range : void 0;
      restoreFocus(target);
      if (activeElement() !== target) {
        return false;
      }
      if (kept && target.contains(kept.range.startContainer)) {
        const { startContainer, startOffset, endContainer, endOffset } = kept.range;
        if (kept.backward) {
          selection?.setBaseAndExtent(
            endContainer,
            endOffset,
            startContainer,
            startOffset
          );
        } else {
          selection?.setBaseAndExtent(
            startContainer,
            startOffset,
            endContainer,
            endOffset
          );
        }
      }
      return true;
    };
    const chain = returnChain(el, take, from, strict);
    if (setting !== "trigger") {
      chain.unshift(() => resolveTarget(setting, el.ownerDocument));
    }
    firstUsable(chain, take);
  }
  function initialFocus(resolve, chosen) {
    if (!focusPending || !shown || !store.get().open || !behavior.movesFocus) {
      return;
    }
    focusPending = false;
    const planned = initialFocusPlan(opener);
    const plan = opener === "initial" && behavior.focusOnMount || planned === "popup" && chosen?.() ? "auto" : planned;
    if (plan === "none") {
      return;
    }
    const run = () => {
      if (!shown || !store.get().open) {
        return;
      }
      const target = plan === "popup" ? shown.el : resolve?.();
      if (!target) {
        return;
      }
      moveFocus(target);
      if (!shown || !store.get().open) {
        return;
      }
      const active2 = activeElement();
      if (!active2 || !composedContains(target, active2) && !composedContains(shown.el, active2)) {
        moveFocus(shown.el);
        return;
      }
      selectFilled(target);
    };
    if (openedOnPress) {
      requestAnimationFrame(() => {
        const active2 = activeElement();
        if (!shown || !active2 || !composedContains(shown.el, active2)) {
          run();
        }
      });
    } else {
      run();
    }
  }
  function attach2(el, config, binding) {
    const cleanups = [];
    const trigger = options.trigger();
    const host = config.host?.() ?? el;
    stopWatching();
    if (opener === "initial" && !before) {
      openedFrom(focusOutside(el));
    }
    const wasHidden = el.hasAttribute("hidden");
    el.removeAttribute("hidden");
    host.removeAttribute("hidden");
    const backdrop = shown?.backdrop;
    if (backdrop) {
      const stop = showBackdrop(backdrop, config.inline);
      cleanups.push(() => {
        stop();
        hideBackdrop(backdrop);
      });
    }
    if (!config.inline) {
      host.setAttribute("popover", "manual");
      try {
        host.showPopover();
      } catch {
      }
      const active2 = scrolled && activeElement();
      if (active2 && composedContains(el, active2)) {
        for (const [box, [top, left]] of scrolled) {
          box.scrollTo({ top, left, behavior: "instant" });
        }
      }
    }
    scrolled = void 0;
    if (binding || wasHidden) {
      entering.add(el);
    }
    if (config.position && options.position) {
      const placement2 = options.position(
        () => config.anchor?.() ?? options.trigger(),
        el,
        config.position,
        // Nothing shows the popup's place, but it would still take the next
        // Escape or outside press, and come back open with its anchor.
        () => options.close("anchor-hidden", { focus: false })
      );
      place2 = placement2.place;
      checkPlacement = placement2.follow;
      cleanups.push(placement2, () => place2 = checkPlacement = void 0);
      if (config.rendered) {
        cleanups.push(config.rendered(placement2.follow));
      }
    }
    if (!config.inline && !supportsTopLayer() && !host.style.zIndex) {
      host.style.zIndex = "2147483000";
    }
    cleanups.push(
      animateIn(
        el,
        enterPending ? () => {
          enterPending = false;
          complete(true);
        } : void 0
      )
    );
    trackInput();
    let modal = quiet2 ? modalTriple(false) : options.modal();
    const blur = behavior.blur;
    const persistent2 = options.persistent?.() ?? [];
    const pressedBackdrop = (target, event) => target === el && !!event && "clientX" in event && outsideBox(
      { x: event.clientX, y: event.clientY },
      el.getBoundingClientRect()
    );
    const returnsTo = returnTrigger() ?? (!trigger && before?.isConnected ? before : void 0);
    if (returnsTo || !trigger) {
      path = [];
    }
    for (let node = returnsTo ?? null; node && node !== el.ownerDocument.body; node = node.parentElement) {
      const { nextElementSibling: next2, previousElementSibling: previous } = node;
      path.push({
        node,
        next: next2 && new WeakRef(next2),
        previous: previous && new WeakRef(previous)
      });
    }
    const own = {
      // Without a trigger, it nests under the open popup it renders inside in
      // the app, though a container takes it elsewhere in the page.
      parent: options.parent?.() ?? (trigger ? findLayer(trigger) : activeLayers().reverse().find((layer2) => {
        const around = layerHosts.get(layer2) ?? layer2.el;
        return !!around && rendersInside(around, el);
      })),
      active: () => store.get().open,
      exiting: () => !store.get().open && store.get().mounted,
      modal: modal.consumeOutsidePress,
      blocking: typeof behavior.blocking === "function" ? behavior.blocking(modal) : behavior.blocking,
      outsidePress: behavior.outsidePress,
      shield: behavior.shield,
      component: options.owner?.component,
      id: options.owner?.id,
      el,
      covers: (target) => host.contains(target),
      contains: (target, event) => el.contains(target) && !pressedBackdrop(target, event) || persistent2.some((node) => node.contains(target)) || (options.contains ? options.contains(target, event) : !!options.trigger()?.contains(target)),
      overBackdrop: (x, y) => closedByPress && !!shown?.backdrop && !outsideBox({ x, y }, shown.backdrop.getBoundingClientRect()) && outsideBox({ x, y }, el.getBoundingClientRect()),
      returnTarget,
      onOutsidePress: (event) => {
        const target = event.composedPath()[0];
        options.close("outside-press", {
          event,
          focus: outsidePressFocus({
            type: event.type,
            focusable: !!target?.closest?.(focusableSelector),
            consumed: modal.consumeOutsidePress
          })
        });
      },
      takesEscape: options.takesEscape,
      onEscape: (event) => {
        event.preventDefault();
        if (options.onEscape) {
          options.onEscape(event);
        } else {
          options.close("escape-key", { event, focus: true });
        }
      },
      onBlur: blur === "never" ? void 0 : blur === "always" ? (event) => options.close("window-blur", { event, focus: false }) : (
        // A click into an iframe never reaches the page.
        ((event) => setTimeout(() => {
          const active2 = focusedFrom(el) ?? el.ownerDocument.activeElement;
          if (active2?.tagName === "IFRAME" && !el.contains(active2)) {
            options.close("focus-out", { event, focus: false });
          }
        }))
      )
    };
    layer = own;
    layerParts.set(own, [el, ...backdrop ? [backdrop] : []]);
    layerHosts.set(own, host);
    cleanups.push(pushLayer(own));
    showsAgain.set(own, {
      inside: (outer) => rendersInside(outer, el) || !!trigger && outer.contains(trigger),
      again: () => {
        const focused = activeElement();
        hide();
        for (const part of [host, backdrop]) {
          try {
            part?.hidePopover();
          } catch {
          }
        }
        show();
        if (focused && focused !== activeElement()) {
          ;
          focused.focus({ preventScroll: true });
        }
      }
    });
    if (modal.inertAndLock) {
      freezing.add(own);
    }
    for (const onShow of [options.onShow, config.onShow]) {
      const cleanup = onShow?.(own);
      if (cleanup) {
        cleanups.push(cleanup);
      }
    }
    let releaseLock;
    let releaseOwnInert;
    let pendingFreeze;
    const freezePage = () => {
      const keep2 = [
        el,
        ...shown?.backdrop ? [shown.backdrop] : [],
        ...persistent2
      ];
      if (trigger && behavior.keepTrigger) {
        keep2.push(trigger);
      }
      for (const layer2 of activeLayers()) {
        if (layer2 !== own && above(layer2, own)) {
          keep2.push(...layerParts.get(layer2) ?? []);
        }
      }
      releaseLock = lockScroll(el.ownerDocument, el);
      const inert = inertOutside(keep2);
      own.keep = inert.keep;
      releaseInert = releaseOwnInert = inert;
    };
    const thawPage = () => {
      pendingFreeze?.();
      releaseOwnInert?.();
      releaseLock?.();
      if (releaseInert === releaseOwnInert) {
        releaseInert = void 0;
      }
      releaseOwnInert = releaseLock = own.keep = void 0;
    };
    if (modal.inertAndLock) {
      pendingFreeze = afterPaint(() => {
        pendingFreeze = void 0;
        if (!store.get().open) {
          return;
        }
        const focused = activeElement();
        freezePage();
        if (tabMode() === "trap" && focused && !usable(focused)) {
          focusPending = true;
          initialFocus(config.initialFocus, config.chosenFocus);
        }
      });
    }
    remodal = () => {
      const next2 = quiet2 ? modalTriple(false) : options.modal();
      own.modal = next2.consumeOutsidePress;
      own.blocking = typeof behavior.blocking === "function" ? behavior.blocking(next2) : behavior.blocking;
      if (next2.inertAndLock) {
        freezing.add(own);
      } else {
        freezing.delete(own);
      }
      if (next2.inertAndLock && !modal.inertAndLock && store.get().open) {
        freezePage();
      } else if (!next2.inertAndLock && modal.inertAndLock) {
        thawPage();
      }
      modal = next2;
    };
    cleanups.push(thawPage, () => remodal = void 0);
    const beneath = new Set(activeLayers());
    for (let up = own.parent; up; up = up.parent) {
      beneath.add(up);
    }
    beneath.delete(own);
    for (const layer2 of beneath) {
      if (layer2.keep && above(own, layer2)) {
        for (const part of [el, ...backdrop ? [backdrop] : []]) {
          cleanups.push(layer2.keep(part));
        }
      }
    }
    if (tabMode() === "flow" && behavior.dismissOnFocusLoss) {
      let press2;
      cleanups.push(
        on(
          el.ownerDocument,
          "mousedown",
          (event) => {
            press2 = event;
            tabbing = false;
            setTimeout(() => {
              if (press2 === event) {
                press2 = void 0;
              }
            });
          },
          { capture: true }
        ),
        on(el.ownerDocument, "focusin", (event) => {
          tabbing = false;
          const target = focusedFrom(el) ?? event.target;
          if (!store.get().open || layerContains(own, target)) {
            return;
          }
          if (press2 && own.contains(target, press2)) {
            return;
          }
          options.close("focus-out", { event, focus: false });
        }),
        // Tab out of the page lands on the body, which fires no focusin. Other
        // blurs to nothing, like a focused control going away, leave it open.
        on(el, "focusout", (event) => {
          if (!tabbing || event.relatedTarget) {
            return;
          }
          setTimeout(() => {
            const now = activeElement(el.ownerDocument);
            if (store.get().open && !(now && layerContains(own, now))) {
              options.close("focus-out", { event, focus: false });
            }
          });
        })
      );
    }
    if (behavior.movesFocus) {
      let focused;
      let recovering;
      const recover = (from) => {
        clearTimeout(recovering);
        recovering = setTimeout(() => {
          const active2 = activeElement(el.ownerDocument);
          if (store.get().open && focusLost(from) && (!active2 || focusLost(active2))) {
            moveFocus(el);
          }
        });
      };
      const lost = new MutationObserver((records) => {
        if (!focused) {
          return;
        }
        const target = focused;
        const around = records.some(
          (record2) => record2.type === "attributes" && record2.target !== el && composedContains(record2.target, target)
        );
        if (!focused.isConnected || around && focusLost(focused)) {
          recover(focused);
          focused = void 0;
        }
      });
      const watched = { childList: true, subtree: true, attributes: true };
      const track = (target) => {
        focused = target;
        for (let root2 = target.getRootNode(); root2 instanceof ShadowRoot && root2 !== el.getRootNode(); root2 = root2.host.getRootNode()) {
          lost.observe(root2, watched);
        }
      };
      lost.observe(el, watched);
      const current = activeElement(el.ownerDocument);
      if (current && composedContains(el, current)) {
        track(current);
      }
      const claim = (event) => {
        if (claimedFocus.has(event)) {
          return false;
        }
        claimedFocus.add(event);
        return true;
      };
      cleanups.push(
        on(el, "focusin", (event) => {
          if (claim(event)) {
            track(event.composedPath()[0]);
          }
        }),
        on(el, "focusout", (event) => {
          if (!claim(event)) {
            return;
          }
          focused = void 0;
          if (!event.relatedTarget) {
            recover(event.composedPath()[0]);
          }
        }),
        () => {
          lost.disconnect();
          clearTimeout(recovering);
        }
      );
    }
    cleanups.push(guardFrames(el, () => tabMode() === "trap"));
    if (behavior.closeWatcher) {
      const stop = watchClose((event) => {
        options.close("back", { event, focus: true });
        return store.get().open;
      });
      if (stop) {
        releaseWatcher = stop;
        cleanups.push(() => {
          stop();
          if (releaseWatcher === stop) {
            releaseWatcher = void 0;
          }
        });
      }
    }
    let seen;
    const onSubmit = (event, form = event.target) => {
      seen = event;
      const submitter = event.submitter;
      const method = submitter?.getAttribute("formmethod") ?? form.getAttribute("method");
      if (event.defaultPrevented || method?.toLowerCase() !== "dialog" || findLayer(form) !== own) {
        return;
      }
      event.preventDefault();
      options.close("close-press", {
        event,
        focus: true,
        returnValue: submitter?.value || void 0
      });
    };
    let late;
    const onOwnSubmit = (event) => {
      const form = event.target;
      late = setTimeout(() => seen !== event && onSubmit(event, form));
    };
    const root = el.getRootNode();
    root.addEventListener("submit", onSubmit);
    el.addEventListener("submit", onOwnSubmit, true);
    cleanups.push(() => {
      root.removeEventListener("submit", onSubmit);
      el.removeEventListener("submit", onOwnSubmit, true);
      clearTimeout(late);
    });
    if (store.get().open && !focusPending && tabMode() === "trap" && focusIsLost()) {
      focusPending = true;
    }
    const inside = activeLayers().filter(
      (other) => other !== own && showsAgain.get(other)?.inside(host)
    );
    for (const other of inside) {
      const shows = showsAgain.get(other);
      const nested = inside.some(
        (mid) => mid !== other && mid.el instanceof HTMLElement && shows.inside(mid.el)
      );
      if (!nested) {
        shows.again();
      }
    }
    queueMicrotask(() => initialFocus(config.initialFocus, config.chosenFocus));
    return () => {
      cleanups.forEach((cleanup) => cleanup());
      if (layer === own) {
        layer = void 0;
      }
      if (store.get().mounted) {
        return;
      }
      el.toggleAttribute("hidden", true);
      if (!config.inline) {
        try {
          host.hidePopover();
        } catch {
        }
      }
    };
  }
  function show(binding = false) {
    if (!bound || shown) {
      return;
    }
    const { el, config } = bound;
    shown = { el, cleanup: () => {
    }, backdrop: config.backdrop?.() };
    shown.cleanup = attach2(el, config, binding);
  }
  function showBackdrop(backdrop, inline = false) {
    backdrop.removeAttribute("hidden");
    if (inline) {
      return animateIn(backdrop);
    }
    backdrop.setAttribute("popover", "manual");
    try {
      backdrop.showPopover();
    } catch {
    }
    if (!supportsTopLayer() && !backdrop.style.zIndex) {
      backdrop.style.zIndex = "2147483000";
    }
    return animateIn(backdrop);
  }
  function hideBackdrop(backdrop) {
    if (!store.get().mounted) {
      backdrop.toggleAttribute("hidden", true);
      try {
        backdrop.hidePopover();
      } catch {
      }
    }
  }
  function hide() {
    if (!shown) {
      return;
    }
    const { cleanup } = shown;
    shown = void 0;
    cleanup();
  }
  function keydown(event) {
    tabbing = event.key === "Tab";
    if (event.key === "Escape" && layer) {
      return escapeLayer(layer, event);
    }
    const popup = shown?.el;
    if (event.key !== "Tab" || !popup) {
      return;
    }
    const mode = tabMode();
    if (mode === "native") {
      return;
    }
    if (mode === "close") {
      return options.close("focus-out", { event, focus: false });
    }
    const list = tabbables(popup);
    const stops2 = composedTabbables(popup);
    const first = stops2[0];
    const last = stops2.at(-1);
    const active2 = activeElement();
    const atStart = !first || active2 === first || active2 === popup;
    const atEnd = !last || active2 === last;
    const ahead2 = mode === "trap" ? positiveTabStops(list, popup) : [];
    if (ahead2.length) {
      const order = [...ahead2, ...list.filter((el) => !ahead2.includes(el))];
      const index = order.indexOf(active2);
      const next2 = active2 === popup ? order.at(event.shiftKey ? -1 : 0) : order.at((index + (event.shiftKey ? -1 : 1)) % order.length);
      const crossing = ahead2.includes(active2) || !!next2 && ahead2.includes(next2);
      const shadow = active2?.shadowRoot;
      const entersShadow = !event.shiftKey && !!shadow && tabbables(shadow).length > 0;
      if (active2 !== popup && (index < 0 || !crossing || entersShadow)) {
        return;
      }
      event.preventDefault();
      next2?.focus({ preventScroll: true });
      return;
    }
    if (mode === "trap") {
      if (event.shiftKey ? atStart : atEnd) {
        event.preventDefault();
        ((event.shiftKey ? last : first) ?? popup).focus({
          preventScroll: true
        });
        return;
      }
      const index = list.indexOf(active2);
      const next2 = index < 0 ? void 0 : list[index + (event.shiftKey ? -1 : 1)];
      const group = next2 && !next2.checked ? radioGroup(next2) : [];
      if (group.some((radio) => radio.checked) && !group.includes(active2)) {
        event.preventDefault();
        next2?.focus({ preventScroll: true });
        return;
      }
      setTimeout(() => {
        const now = activeElement(popup.ownerDocument);
        if (shown?.el === popup && !(now && (composedContains(popup, now) || !!layer && layerContains(layer, now)))) {
          ;
          ((event.shiftKey ? last : first) ?? popup).focus({
            preventScroll: true
          });
        }
      });
      return;
    }
    const trigger = options.trigger() ?? (before?.isConnected ? before : void 0);
    if (!trigger) {
      return;
    }
    if (event.shiftKey && atStart) {
      event.preventDefault();
      trigger.focus({ preventScroll: true });
    } else if (!event.shiftKey && atEnd) {
      const next2 = nextTabbable(trigger, popup);
      if (!next2) {
        return;
      }
      event.preventDefault();
      next2.focus();
    }
  }
  return {
    // Call from the content slot's `bind`. Content kept mounted binds while
    // closed and shows when the popup opens. Vue sets refs on a client-only
    // mount before the app is in the document, and a disconnected popup can't
    // be shown, so it waits for that.
    bind(el, config = {}) {
      let cancelled = false;
      const unregister = registerPopupElement(el);
      const start = () => {
        bound = { el, config };
        if (store.get().mounted) {
          if (shown && shown.el !== el) {
            hide();
          }
          show(true);
        }
      };
      if (el.isConnected) {
        start();
      } else {
        queueMicrotask(() => {
          if (!cancelled && el.isConnected) {
            start();
          }
        });
      }
      return () => {
        cancelled = true;
        const setting = options.finalFocus?.() ?? "trigger";
        unregister();
        if (bound?.el !== el) {
          return;
        }
        bound = void 0;
        if (shown?.el === el) {
          const active2 = activeElement();
          const held5 = store.get().open && behavior.movesFocus && !quiet2 && (!active2 || active2 === el.ownerDocument.body || composedContains(el, active2));
          const from = upstream;
          hide();
          if (held5) {
            const range = caret;
            caret = void 0;
            queueMicrotask(() => {
              if (!bound && !el.isConnected && focusIsLost()) {
                returnFocus(el, from, true, range, setting);
              }
            });
          }
        }
      };
    },
    // Call from the content's keydown, for keys from this popup only.
    keydown,
    // Call from the trigger's keydown. Tab from the trigger enters an open
    // flowing popup, even when it renders somewhere else in the document.
    triggerKeydown(event) {
      const popup = shown?.el;
      if (event.key !== "Tab" || event.shiftKey || !popup || !store.get().open) {
        return;
      }
      if (tabMode() !== "flow") {
        return;
      }
      event.preventDefault();
      (composedTabbables(popup)[0] ?? popup).focus({ preventScroll: true });
    },
    // Call before opening, with how and from what event.
    opening(by, event) {
      opener = by;
      openedOnPress = event?.type === "pointerdown";
      openedByKey = event?.type === "keydown";
    },
    opener: () => opener,
    // For the popup's control only: hears every open and close first, from any
    // source, and returns why a close happened. A second call replaces the first.
    observe(listener) {
      observer = listener;
    },
    // Asks the component to close, returning focus, like a sheet swiped away.
    requestClose: (reason, event) => options.close(reason, { event, focus: true }),
    // Where focus goes on the next close. Reset after every close, and on open.
    returnFocus(mode) {
      returnMode = mode;
    },
    // Runs the component's initial focus now, like when a controller asks an open popup.
    initialFocus,
    // Places the shown popup again now, without animating, like once its size is known.
    place: () => place2?.(),
    // Checks the shown popup's placement without starting it over, like when
    // its arrow binds late, so an animation it runs goes on.
    checkPlacement: () => checkPlacement?.(),
    // Applies `modal` again while shown, after it changed, like a sheet
    // crossing the snap point above which it's modal. Focus doesn't move.
    updateModal: () => remodal?.(),
    layer: () => layer,
    element: () => shown?.el,
    // For a component whose state the layer reads through a lens, which
    // derives `mounted` with a controlled `open` itself.
    mountedAs,
    // Call from a backdrop's `bind`. A backdrop that binds after its popup
    // has shown goes into the top layer, and the popup goes back above it.
    // Returns a cleanup.
    backdrop(backdrop) {
      if (!shown || shown.backdrop === backdrop) {
        return () => {
        };
      }
      const { el } = shown;
      const host = bound?.config.host?.() ?? el;
      const inline = !!bound?.config.inline;
      shown.backdrop = backdrop;
      const stop = showBackdrop(backdrop, inline);
      const active2 = activeElement();
      if (!inline) {
        try {
          host.hidePopover();
          host.showPopover();
        } catch {
        }
      }
      if (active2 && active2 !== activeElement()) {
        active2.focus({ preventScroll: true });
      }
      const release4 = layer?.keep?.(backdrop);
      return () => {
        release4?.();
        stop();
        if (shown?.backdrop === backdrop) {
          shown.backdrop = void 0;
        }
        hideBackdrop(backdrop);
      };
    }
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/modal-attribute.js
function modalAttribute(attribute) {
  if (attribute === null) {
    return void 0;
  }
  if (attribute === "false") {
    return false;
  }
  if (attribute === "pointer" || attribute === "trap-focus") {
    return attribute;
  }
  return true;
}
function pointerModalAttribute(attribute) {
  if (attribute === null) {
    return void 0;
  }
  if (attribute === "false") {
    return false;
  }
  if (attribute === "pointer") {
    return "pointer";
  }
  return true;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/anchoring.js
init_sides();
var supported;
function supportsAnchoring() {
  supported ??= typeof CSS !== "undefined" && typeof CSS.supports === "function" && [
    "position-anchor: --a",
    "position-try-fallbacks: flip-y",
    "position-visibility: always"
  ].every((declaration) => CSS.supports(declaration));
  return supported;
}
var fillsLayoutViewport = (viewport) => {
  const root = document.documentElement;
  return !viewport.x && !viewport.y && Math.abs(viewport.width - root.clientWidth) < 1 && Math.abs(viewport.height - root.clientHeight) < 1;
};
function anchorable(anchor, shown, el, style, viewport) {
  if (!supportsAnchoring() || anchor.getRootNode() !== el.getRootNode() || !(shown.width || shown.height) || !fillsLayoutViewport(viewport)) {
    return false;
  }
  const moves2 = (durations) => durations.split(",").some((duration) => parseFloat(duration) > 0);
  return !moves2(style.transitionDuration) && (style.animationName === "none" || !moves2(style.animationDuration));
}
function anchorStyles(name, side, align, options, size) {
  const { sideOffset, alignOffset, collisionPadding: padding } = options;
  const vertical = side === "top" || side === "bottom";
  const [start, end] = vertical ? ["left", "right"] : ["top", "bottom"];
  const length = vertical ? size.width : size.height;
  const ideal = align === "start" ? `anchor(${start}) + ${alignOffset}px` : align === "end" ? `anchor(${end}) - ${length + alignOffset}px` : `anchor(center) - ${length / 2 - alignOffset}px`;
  const facing = opposite[side];
  return {
    // Whole pixels, so text inside renders the same each time.
    [facing]: `round(anchor(${side}), 1px)`,
    [side]: "auto",
    [`margin-${facing}`]: `${sideOffset}px`,
    [`margin-${side}`]: `${padding}px`,
    [start]: `round(min(max(${ideal}, min(${padding}px, anchor(${end}))), max(100% - ${length + padding}px, anchor(${start}) - ${length}px)), 1px)`,
    "position-anchor": name,
    "position-try-fallbacks": vertical ? "flip-y" : "flip-x",
    // Its initial value hides a popup whose anchor is scrolled out of view.
    "position-visibility": "always"
  };
}
var names3 = /* @__PURE__ */ new WeakMap();
var named = globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.anchor-names@1")] ??= { count: 0 };
function nameAnchor(anchor) {
  let name = names3.get(anchor);
  if (!name) {
    name = `--ui-anchor-${++named.count}`;
    names3.set(anchor, name);
  }
  const own = anchor.style.getPropertyValue("anchor-name");
  if (!own.split(",").some((part) => part.trim() === name)) {
    const current = getComputedStyle(anchor).getPropertyValue("anchor-name");
    anchor.style.setProperty(
      "anchor-name",
      current && current !== "none" ? `${current}, ${name}` : name
    );
  }
  return name;
}
function unnameAnchor(anchor) {
  const name = names3.get(anchor);
  const rest = anchor.style.getPropertyValue("anchor-name").split(",").map((part) => part.trim()).filter((part) => part && part !== name);
  if (rest.length) {
    anchor.style.setProperty("anchor-name", rest.join(", "));
  } else {
    anchor.style.removeProperty("anchor-name");
  }
  if (!anchor.getAttribute("style")) {
    anchor.removeAttribute("style");
  }
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/moves.js
var wakers = /* @__PURE__ */ new Map();
var idle = () => {
};
var unlisten = idle;
var wakeOutside = (event) => wakers.forEach(
  (popup, wake) => event.target instanceof Node && popup?.contains(event.target) || wake()
);
var wakeOnChanges = (records) => wakers.forEach(
  (popup, wake) => records.some(
    (record2) => record2.attributeName != "aria-activedescendant" && !popup?.contains(record2.target)
  ) && wake()
);
function listen2() {
  const listening = new AbortController();
  const options = { capture: true, passive: true, signal: listening.signal };
  const targets = [
    // Pointer moves and focus can change layout through `:hover` and `:focus`
    // styles, and typing through fields that grow with their text. A
    // transition starts after its delay.
    [
      document,
      [
        "scroll",
        "load",
        "input",
        "pointermove",
        "focusin",
        "transitionstart",
        "animationstart"
      ]
    ],
    [window, ["resize"]],
    // Pinch zoom moves the visual viewport without resizing the window.
    [window.visualViewport, ["resize", "scroll"]],
    [document.fonts, ["loadingdone"]]
  ];
  for (const [target, types] of targets) {
    for (const type of types) {
      target?.addEventListener(type, wakeOutside, options);
    }
  }
  const changes2 = new MutationObserver(wakeOnChanges);
  changes2.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true
  });
  return () => {
    listening.abort();
    changes2.disconnect();
  };
}
var roots = /* @__PURE__ */ new Map();
function listenIn2(root) {
  const listening = new AbortController();
  const options = { capture: true, passive: true, signal: listening.signal };
  for (const type of ["scroll", "load", "transitionstart", "animationstart"]) {
    root.addEventListener(type, wakeOutside, options);
  }
  const changes2 = new MutationObserver(wakeOnChanges);
  changes2.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true
  });
  return () => {
    listening.abort();
    changes2.disconnect();
  };
}
function shadowRootsAround(node) {
  const found2 = [];
  for (let at = node; at; ) {
    if (at.nodeType === 11 && "host" in at) {
      found2.push(at);
      at = at.host;
    } else {
      at = at.assignedSlot ?? at.parentNode;
    }
  }
  return found2;
}
function watchShadowRoots(shadowRoots) {
  const watched = [...shadowRoots];
  for (const root of watched) {
    const entry = roots.get(root) ?? { count: 0, stop: listenIn2(root) };
    entry.count++;
    roots.set(root, entry);
  }
  return () => {
    for (const root of watched.splice(0)) {
      const entry = roots.get(root);
      if (--entry.count) {
        continue;
      }
      entry.stop();
      roots.delete(root);
    }
  };
}
function watchMoves(wake, popup) {
  if (!wakers.size) {
    unlisten = listen2();
  }
  const sizes = typeof ResizeObserver == "function" ? new ResizeObserver(wake) : void 0;
  if (popup) {
    sizes?.observe(popup);
  }
  wakers.set(wake, sizes && popup);
  return () => {
    sizes?.disconnect();
    wakers.delete(wake);
    if (wakers.size) {
      return;
    }
    unlisten();
    unlisten = idle;
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/position.js
init_sides();
init_style();
function renderedRect(el) {
  let rendered2 = el;
  if (!el.getClientRects().length) {
    if (getComputedStyle(el).display !== "contents") {
      return void 0;
    }
    rendered2 = el.ownerDocument.createRange();
    rendered2.selectNodeContents(el);
    if (!rendered2.getClientRects().length) {
      return void 0;
    }
  }
  const { x, y, width, height } = rendered2.getBoundingClientRect();
  return { x, y, width, height };
}
function anchorRect(anchor) {
  const rect = "getBoundingClientRect" in anchor ? anchor.getBoundingClientRect() : { width: 0, height: 0, ...anchor };
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    left: rect.x,
    top: rect.y,
    right: rect.x + rect.width,
    bottom: rect.y + rect.height
  };
}
var isVertical = (side) => side === "top" || side === "bottom";
function place(anchor, size, side, align, options) {
  const { sideOffset, alignOffset } = options;
  const vertical = side === "top" || side === "bottom";
  let x = 0;
  let y = 0;
  if (side === "bottom") {
    y = anchor.y + anchor.height + sideOffset;
  }
  if (side === "top") {
    y = anchor.y - size.height - sideOffset;
  }
  if (side === "right") {
    x = anchor.x + anchor.width + sideOffset;
  }
  if (side === "left") {
    x = anchor.x - size.width - sideOffset;
  }
  if (vertical) {
    if (align === "start") {
      x = anchor.x + alignOffset;
    }
    if (align === "center") {
      x = anchor.x + anchor.width / 2 - size.width / 2 + alignOffset;
    }
    if (align === "end") {
      x = anchor.x + anchor.width - size.width - alignOffset;
    }
  } else {
    if (align === "start") {
      y = anchor.y + alignOffset;
    }
    if (align === "center") {
      y = anchor.y + anchor.height / 2 - size.height / 2 + alignOffset;
    }
    if (align === "end") {
      y = anchor.y + anchor.height - size.height - alignOffset;
    }
  }
  return { x, y };
}
function overflow(side, point, size, viewport, padding) {
  if (side === "bottom") {
    return point.y + size.height - (viewport.y + viewport.height - padding);
  }
  if (side === "top") {
    return viewport.y + padding - point.y;
  }
  if (side === "right") {
    return point.x + size.width - (viewport.x + viewport.width - padding);
  }
  return viewport.x + padding - point.x;
}
function available(side, anchor, viewport, options) {
  const { sideOffset, collisionPadding: padding } = options;
  const height = side === "bottom" ? viewport.y + viewport.height - padding - (anchor.y + anchor.height + sideOffset) : side === "top" ? anchor.y - sideOffset - padding - viewport.y : viewport.height - padding * 2;
  const width = side === "right" ? viewport.x + viewport.width - padding - (anchor.x + anchor.width + sideOffset) : side === "left" ? anchor.x - sideOffset - padding - viewport.x : viewport.width - padding * 2;
  return { width: Math.max(0, width), height: Math.max(0, height) };
}
var physicalAlign = (side, align, rtl = false) => rtl && isVertical(side) && align !== "center" ? align === "start" ? "end" : "start" : align;
var clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));
function computePlacement(anchor, size, visible, placement2) {
  const viewport = { x: 0, y: 0, ...visible };
  const options = {
    ...placement2,
    side: physicalSide(placement2.side, placement2.rtl)
  };
  const align = physicalAlign(options.side, options.align, options.rtl);
  let side = options.side;
  let point = place(anchor, size, side, align, options);
  const over = overflow(side, point, size, viewport, options.collisionPadding);
  if (over > 0) {
    const other = opposite[side];
    const otherPoint = place(anchor, size, other, align, options);
    if (overflow(other, otherPoint, size, viewport, options.collisionPadding) < over) {
      side = other;
      point = otherPoint;
    }
  }
  const padding = options.collisionPadding;
  const room = available(side, anchor, viewport, options);
  let inside = false;
  if (overflow(side, point, size, viewport, padding) > 0) {
    if ((side === "top" || side === "bottom") && size.height && (anchor.height >= size.height || options.inside)) {
      inside = true;
      point.y = clamp(
        clamp(
          point.y,
          viewport.y + padding,
          viewport.y + viewport.height - size.height - padding
        ),
        anchor.y,
        anchor.y + anchor.height - size.height
      );
      room.height = Math.max(0, viewport.height - padding * 2);
    } else if ((side === "left" || side === "right") && size.width && (anchor.width >= size.width || options.inside)) {
      inside = true;
      point.x = clamp(
        clamp(
          point.x,
          viewport.x + padding,
          viewport.x + viewport.width - size.width - padding
        ),
        anchor.x,
        anchor.x + anchor.width - size.width
      );
      room.width = Math.max(0, viewport.width - padding * 2);
    }
  }
  if (side === "top" || side === "bottom") {
    const x = clamp(
      point.x,
      viewport.x + padding,
      viewport.x + viewport.width - size.width - padding
    );
    point.x = x === point.x ? x : clamp(x, anchor.x - size.width, anchor.x + anchor.width);
  } else {
    const y = clamp(
      point.y,
      viewport.y + padding,
      viewport.y + viewport.height - size.height - padding
    );
    point.y = y === point.y ? y : clamp(y, anchor.y - size.height, anchor.y + anchor.height);
  }
  return {
    ...point,
    side,
    align: options.align,
    available: room,
    inside
  };
}
var stillFrames = 3;
var slowCheck = 500;
var roomVariables = ["--available-height", "--available-width"];
var roomRegistered = false;
function preparePosition() {
  if (roomRegistered) {
    return;
  }
  roomRegistered = true;
  ahead(() => registerUninherited(roomVariables));
}
function createWriter(el) {
  const written = /* @__PURE__ */ new Map();
  const changed2 = (name, value) => {
    if (written.get(name) === value) {
      return false;
    }
    written.set(name, value);
    return true;
  };
  return {
    style(name, value) {
      if (changed2(`style:${name}`, value)) {
        el.style.setProperty(name, value);
      }
    },
    attribute(name, value) {
      if (!changed2(name, value)) {
        return;
      }
      if (value === null) {
        el.removeAttribute(name);
      } else {
        el.setAttribute(name, value);
      }
    },
    reset: () => written.clear()
  };
}
function visibleViewport() {
  const visual = window.visualViewport;
  return {
    x: visual?.offsetLeft ?? 0,
    y: visual?.offsetTop ?? 0,
    width: visual?.width ?? document.documentElement.clientWidth,
    height: visual?.height ?? document.documentElement.clientHeight
  };
}
function position(anchorOrGetter, el, optionsOrGetter = {}, onAnchorHidden) {
  const read = () => typeof optionsOrGetter === "function" ? optionsOrGetter() : optionsOrGetter;
  const anchorOf = () => typeof anchorOrGetter === "function" ? anchorOrGetter() : anchorOrGetter;
  const resolve = (options) => ({
    side: options.side ?? "bottom",
    align: options.align ?? "start",
    sideOffset: Number(options.sideOffset ?? 4),
    alignOffset: Number(options.alignOffset ?? 0),
    collisionPadding: Number(options.collisionPadding ?? 8)
  });
  registerUninherited(roomVariables);
  Object.assign(el.style, {
    position: "fixed",
    inset: "auto",
    margin: "0",
    left: "0",
    top: "0"
  });
  const popup = createWriter(el);
  const style = getComputedStyle(el);
  let arrowWriter;
  let last = "";
  let insideAt = "";
  let placed = false;
  let renderedAnchor;
  let unwatched = false;
  let stopped = false;
  let watchedRoots = [];
  let unwatchRoots = () => {
  };
  let decided = false;
  let anchoring;
  let anchoredAt = { left: "0", top: "0" };
  let lastAnchorBox;
  const anchoredStyles = /* @__PURE__ */ new Set();
  function unanchor(at = { left: "0", top: "0" }) {
    if (anchoring) {
      unnameAnchor(anchoring.anchor);
    }
    anchoring = void 0;
    for (const name of anchoredStyles) {
      popup.style(name, "");
    }
    anchoredStyles.clear();
    last = "";
    popup.style("inset", "auto");
    popup.style("margin", "0");
    popup.style("left", at.left);
    popup.style("top", at.top);
  }
  function update() {
    if (stopped) {
      return false;
    }
    const options = read();
    const resolved = resolve(options);
    const arrowPadding = Number(options.arrowPadding ?? 6);
    const anchor = anchorOf();
    if (!anchor) {
      return false;
    }
    const node = "nodeType" in anchor ? anchor : void 0;
    const shown = node && renderedRect(node);
    if (node && placed && (!node.isConnected || !shown)) {
      if (anchoring) {
        unanchor(anchoredAt);
      }
      if (node.isConnected && renderedAnchor === node) {
        renderedAnchor = void 0;
        onAnchorHidden?.();
      }
      return false;
    }
    renderedAnchor = shown ? node : void 0;
    const around = node ? shadowRootsAround(node) : [];
    if (around.length !== watchedRoots.length || around.some((root, index) => root !== watchedRoots[index])) {
      unwatchRoots();
      watchedRoots = around;
      unwatchRoots = watchShadowRoots(around);
    }
    unwatched = !node && "getBoundingClientRect" in anchor;
    const viewport = visibleViewport();
    if (anchoring && (node !== anchoring.anchor || !fillsLayoutViewport(viewport))) {
      unanchor();
    }
    if (!decided) {
      decided = true;
      if (node && shown && anchorable(node, shown, el, style, viewport)) {
        anchoring = { anchor: node, name: nameAnchor(node) };
      } else {
        for (const name of leftoverStyles) {
          if (el.style.getPropertyValue(name)) {
            el.style.removeProperty(name);
          }
        }
      }
    } else if (anchoring) {
      nameAnchor(anchoring.anchor);
    }
    const first = !placed;
    const settles = first && entering.has(el);
    const transition = el.style.transition;
    if (first && !settles) {
      el.style.transition = "none";
    }
    const a = anchorRect(shown ?? anchor);
    const offsets = { width: el.offsetWidth, height: el.offsetHeight };
    const arrow = arrowOf(options);
    const arrowSize = arrow ? { width: arrow.offsetWidth, height: arrow.offsetHeight } : void 0;
    const surroundings = `${a.x},${a.y},${a.width},${a.height},${viewport.x},${viewport.y},${viewport.width},${viewport.height},${resolved.side},${resolved.align},${resolved.sideOffset},${resolved.alignOffset},${resolved.collisionPadding}`;
    const content = `${el.scrollWidth},${el.scrollHeight}`;
    const key = `${surroundings},${offsets.width},${offsets.height},${content},${arrowSize?.width ?? ""},${arrowSize?.height ?? ""},${arrowPadding}`;
    if (key === last && (!arrow || arrow === arrowWriter?.el)) {
      return false;
    }
    last = key;
    const inner = {
      left: el.clientLeft,
      top: el.clientTop,
      width: el.clientWidth,
      height: el.clientHeight
    };
    const rtl = style.direction === "rtl";
    const exact = exactSize(style, offsets);
    if (anchoring) {
      const side = physicalSide(resolved.side, rtl);
      const styles = anchorStyles(
        anchoring.name,
        side,
        physicalAlign(side, resolved.align, rtl),
        resolved,
        exact
      );
      for (const [name, value] of Object.entries(styles)) {
        anchoredStyles.add(name);
        popup.style(name, value);
      }
    }
    const box = untransformed(el.getBoundingClientRect(), exact, style);
    const { scale } = box;
    let size = {
      width: exact.width * scale.x,
      height: exact.height * scale.y
    };
    const placement2 = {
      ...resolved,
      inside: insideAt === surroundings,
      sideOffset: resolved.sideOffset * (isVertical(resolved.side) ? scale.y : scale.x),
      alignOffset: resolved.alignOffset * (isVertical(resolved.side) ? scale.x : scale.y),
      rtl
    };
    const anchorBox = { x: a.x, y: a.y, width: a.width, height: a.height };
    let result = computePlacement(anchorBox, size, viewport, placement2);
    const vertical = isVertical(result.side);
    const length = vertical ? "height" : "width";
    const room = vertical ? "--available-height" : "--available-width";
    const given = el.style.getPropertyValue(room);
    let outgrew = false;
    if (exact[length] >= parseFloat(given) - 1) {
      const larger = computePlacement(
        anchorBox,
        { ...size, [length]: size[length] + 1 },
        viewport,
        placement2
      );
      if (larger.side !== result.side) {
        const lengthScale = vertical ? scale.y : scale.x;
        el.style.setProperty(
          room,
          `${larger.available[length] / lengthScale}px`
        );
        const measured2 = exactSize(style, {
          width: el.offsetWidth,
          height: el.offsetHeight
        });
        el.style.setProperty(room, given);
        const grown = { ...size, [length]: measured2[length] * lengthScale };
        const flipped = computePlacement(anchorBox, grown, viewport, placement2);
        if (flipped.side !== result.side) {
          size = grown;
          result = flipped;
          outgrew = true;
        }
      }
    }
    insideAt = result.inside ? surroundings : "";
    const previous = lastAnchorBox;
    lastAnchorBox = anchorBox;
    const near = (point) => Math.abs(box.x - point.x) <= 1 && Math.abs(box.y - point.y) <= 1;
    if (anchoring) {
      const caughtUp = near(result);
      const behind = !caughtUp && (outgrew || !!previous && near(computePlacement(previous, size, viewport, placement2)));
      if (!caughtUp && !behind) {
        unanchor();
        if (!settles) {
          el.style.transition = transition;
        }
        return update();
      }
      if (behind) {
        last = "";
      }
      anchoredAt = {
        left: `${parseFloat(style.left) + parseFloat(style.marginLeft)}px`,
        top: `${parseFloat(style.top) + parseFloat(style.marginTop)}px`
      };
    } else {
      const origin = {
        x: box.x - (parseFloat(style.left) || 0) * scale.x,
        y: box.y - (parseFloat(style.top) || 0) * scale.y
      };
      const ratio = el.ownerDocument.defaultView?.devicePixelRatio || 1;
      const snap = (value) => Math.round(value * ratio) / ratio;
      popup.style("left", `${snap((result.x - origin.x) / scale.x)}px`);
      popup.style("top", `${snap((result.y - origin.y) / scale.y)}px`);
    }
    const across = isVertical(result.side) ? scale.x : scale.y;
    if (first) {
      placed = true;
      if (!settles) {
        void style.left;
        el.style.transition = transition;
      }
    }
    popup.attribute("data-side", result.side);
    popup.attribute("data-align", result.align);
    popup.style("--available-height", `${result.available.height / scale.y}px`);
    popup.style("--available-width", `${result.available.width / scale.x}px`);
    popup.style("--anchor-width", `${a.width / scale.x}px`);
    popup.style("--anchor-height", `${a.height / scale.y}px`);
    const [originX, originY] = transformOrigin(
      result.side,
      result.align,
      rtl,
      a,
      size,
      result
    );
    popup.style(
      "--transform-origin",
      `${Math.round(originX / scale.x)}px ${Math.round(originY / scale.y)}px`
    );
    const paddingBox = {
      x: result.x + inner.left * scale.x,
      y: result.y + inner.top * scale.y,
      width: inner.width * scale.x,
      height: inner.height * scale.y
    };
    const edge = arrowOffset(a, paddingBox, result.side, arrowPadding * across);
    popup.style("--arrow-offset", `${Math.round(edge / across)}px`);
    if (arrow && arrowSize) {
      const box2 = { ...paddingBox, ...size };
      const length2 = {
        width: arrowSize.width * scale.x,
        height: arrowSize.height * scale.y
      };
      const placed2 = computeArrow(
        a,
        box2,
        length2,
        result.side,
        arrowPadding * across
      );
      const offset = Math.round(placed2.offset / across);
      if (arrowWriter?.el !== arrow) {
        arrowWriter = { el: arrow, write: createWriter(arrow) };
      }
      const { write } = arrowWriter;
      write.style("position", "absolute");
      write.style("left", isVertical(result.side) ? `${offset}px` : "");
      write.style("top", isVertical(result.side) ? "" : `${offset}px`);
      write.attribute("data-side", result.side);
      write.attribute("data-align", result.align);
      write.attribute("data-arrow-clamped", placed2.clamped ? "" : null);
    }
    return true;
  }
  let frame = 0;
  let still = 0;
  function loop() {
    frame = 0;
    still = update() ? 0 : still + 1;
    if (still < stillFrames || unwatched) {
      frame = requestAnimationFrame(loop);
    }
  }
  function wake() {
    still = 0;
    frame ||= requestAnimationFrame(loop);
  }
  const unwatch = watchMoves(wake, el);
  const slow = setInterval(() => frame || update() && wake(), slowCheck);
  update();
  wake();
  const stop = () => {
    cancelAnimationFrame(frame);
    clearInterval(slow);
    unwatch();
    unwatchRoots();
    watchedRoots = [];
    stopped = true;
  };
  const initial = read();
  let asked = optionsKey(initial);
  let askedArrow = arrowOf(initial);
  function follow() {
    const options = read();
    const next2 = optionsKey(options);
    const arrow = arrowOf(options);
    if (next2 === asked && arrow === askedArrow) {
      return;
    }
    asked = next2;
    askedArrow = arrow;
    wake();
  }
  return Object.assign(stop, {
    follow,
    place() {
      placed = false;
      last = "";
      popup.reset();
      arrowWriter?.write.reset();
      update();
    }
  });
}
var leftoverStyles = [
  "position-anchor",
  "position-try-fallbacks",
  "position-visibility"
];
var arrowOf = (options) => typeof options.arrow === "function" ? options.arrow() : options.arrow;
var optionsKey = (options) => [
  options.side,
  options.align,
  options.sideOffset,
  options.alignOffset,
  options.collisionPadding,
  options.arrowPadding
].join();
function exactSize(style, offsets) {
  const px = (name) => parseFloat(style.getPropertyValue(name)) || 0;
  const edges = (start, end) => style.boxSizing === "border-box" ? 0 : px(`padding-${start}`) + px(`padding-${end}`) + px(`border-${start}-width`) + px(`border-${end}-width`);
  const width = parseFloat(style.width) + edges("left", "right");
  const height = parseFloat(style.height) + edges("top", "bottom");
  const exact = {
    width: Math.abs(width - offsets.width) < 1,
    height: Math.abs(height - offsets.height) < 1
  };
  return {
    width: exact.width ? width : offsets.width,
    height: exact.height ? height : offsets.height,
    exact
  };
}
var angle = (value) => {
  const number = parseFloat(value) || 0;
  if (value.endsWith("turn")) {
    return number * 2 * Math.PI;
  }
  if (value.endsWith("grad")) {
    return number * Math.PI / 200;
  }
  if (value.endsWith("rad")) {
    return number;
  }
  return number * Math.PI / 180;
};
var remainingScale = (shown, whole, exact = false) => whole > 0.01 && Math.abs(shown - whole) >= (exact ? 0.05 : 1) ? shown / whole : 1;
function untransformed(rect, size, style) {
  const hasTranslate = !!style.translate && style.translate !== "none";
  const hasRotate = !!style.rotate && style.rotate !== "none";
  const hasScale = !!style.scale && style.scale !== "none";
  const hasTransform = !!style.transform && style.transform !== "none";
  if (!hasTranslate && !hasRotate && !hasScale && !hasTransform) {
    return {
      x: rect.x,
      y: rect.y,
      scale: {
        x: remainingScale(rect.width, size.width, size.exact?.width),
        y: remainingScale(rect.height, size.height, size.exact?.height)
      }
    };
  }
  const [originX = 0, originY = 0] = style.transformOrigin.split(" ").map((part) => parseFloat(part) || 0);
  const length = (part, whole) => !part ? 0 : part.endsWith("%") ? parseFloat(part) / 100 * whole : parseFloat(part) || 0;
  const moves2 = hasTranslate ? style.translate.split(" ") : [];
  const moveX = length(moves2[0], size.width);
  const moveY = length(moves2[1], size.height);
  const turn = hasRotate ? style.rotate.split(" ") : [];
  const named2 = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[turn[0]];
  const [kx, ky, kz] = named2 ?? (turn.length === 4 ? turn.slice(0, 3).map(parseFloat) : [0, 0, 1]);
  const axis = Math.hypot(kx, ky, kz) || 1;
  const [ux, uy, uz] = [kx / axis, ky / axis, kz / axis];
  const radians = turn.length ? angle(turn[turn.length - 1]) : 0;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  const r = [
    cos + (1 - cos) * ux * ux,
    (1 - cos) * ux * uy - sin * uz,
    (1 - cos) * ux * uy + sin * uz,
    cos + (1 - cos) * uy * uy
  ];
  const [scaleX = 1, scaleY = scaleX] = hasScale ? style.scale.split(" ").map(parseFloat) : [];
  const matrix = hasTransform ? /^matrix(3d)?\((.*)\)$/.exec(style.transform) : null;
  const m = matrix?.[2].split(",").map(parseFloat) ?? [];
  const [a, b, c, d, e, f, p, q, w] = !matrix ? [1, 0, 0, 1, 0, 0, 0, 0, 1] : matrix[1] ? [m[0], m[1], m[4], m[5], m[12], m[13], m[3], m[7], m[15]] : [...m, 0, 0, 1];
  const corner = (x, y) => {
    const [dx, dy] = [x - originX, y - originY];
    const depth = p * dx + q * dy + w || 1;
    const tx = scaleX * (a * dx + c * dy + e) / depth;
    const ty = scaleY * (b * dx + d * dy + f) / depth;
    return [
      originX + moveX + r[0] * tx + r[1] * ty,
      originY + moveY + r[2] * tx + r[3] * ty
    ];
  };
  const corners = [
    corner(0, 0),
    corner(size.width, 0),
    corner(0, size.height),
    corner(size.width, size.height)
  ];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const scale = {
    x: remainingScale(rect.width, Math.max(...xs) - left, size.exact?.width),
    y: remainingScale(rect.height, Math.max(...ys) - top, size.exact?.height)
  };
  return { x: rect.x - scale.x * left, y: rect.y - scale.y * top, scale };
}
function computeArrow(anchor, popup, arrow, side, padding) {
  const vertical = side === "top" || side === "bottom";
  const length = vertical ? arrow.width : arrow.height;
  const center = vertical ? anchor.x + anchor.width / 2 - popup.x : anchor.y + anchor.height / 2 - popup.y;
  const ideal = center - length / 2;
  const max = (vertical ? popup.width : popup.height) - length - padding;
  const offset = Math.max(padding, Math.min(ideal, max));
  return { offset: Math.round(offset), clamped: Math.abs(offset - ideal) > 0.5 };
}
function arrowOffset(anchor, box, side, padding) {
  const vertical = side === "top" || side === "bottom";
  const center = vertical ? anchor.x + anchor.width / 2 - box.x : anchor.y + anchor.height / 2 - box.y;
  const length = vertical ? box.width : box.height;
  return Math.round(
    Math.min(Math.max(center, padding), Math.max(padding, length - padding))
  );
}
function transformOrigin(side, align, rtl, a, size, point) {
  if (side === "top" || side === "bottom") {
    const start = rtl ? a.right - point.x : a.left - point.x;
    const end = rtl ? a.left - point.x : a.right - point.x;
    const x = align === "center" ? a.left + a.width / 2 - point.x : align === "start" ? start : end;
    if (point.inside) {
      return [x, side === "bottom" ? 0 : size.height];
    }
    return [x, (side === "bottom" ? a.bottom : a.top) - point.y];
  }
  const y = align === "center" ? a.top + a.height / 2 - point.y : align === "start" ? a.top - point.y : a.bottom - point.y;
  if (point.inside) {
    return [side === "right" ? 0 : size.width, y];
  }
  return [(side === "right" ? a.right : a.left) - point.x, y];
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/focus/collection.js
function moveIndex(index, step, count2, loop) {
  if (step === "first") {
    return 0;
  }
  if (step === "last") {
    return count2 - 1;
  }
  const next2 = index + step;
  if (loop) {
    return (next2 % count2 + count2) % count2;
  }
  return Math.max(0, Math.min(count2 - 1, next2));
}
function scrollToShow(scroll, viewport, start, size, before = 0, after = 0) {
  if (start - before < scroll) {
    return Math.max(0, start - before);
  }
  if (start + size + after > scroll + viewport) {
    return Math.max(0, start + size + after - viewport);
  }
  return scroll;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/focus/move-wait.js
init_env();
function watchMoveWait(from, leave2) {
  if (!isBrowser) {
    return () => {
    };
  }
  const doc = from?.ownerDocument ?? document;
  let watching2 = true;
  const stop = () => {
    watching2 = false;
    doc.removeEventListener("focusin", focusIn, true);
    doc.removeEventListener("focusout", focusOut, true);
    doc.removeEventListener("pointerdown", pressed, true);
    doc.removeEventListener("keydown", pressed, true);
  };
  const left = (target, event) => {
    if (watching2) {
      stop();
      leave2(target, event);
    }
  };
  const focusIn = (event) => left(event.target, event);
  const pressed = (event) => left(null, event);
  const focusOut = (event) => {
    if (from && event.target === from && !event.relatedTarget) {
      queueMicrotask(() => {
        if (from.isConnected && doc.activeElement !== from) {
          left(null);
        }
      });
    }
  };
  doc.addEventListener("focusin", focusIn, true);
  doc.addEventListener("focusout", focusOut, true);
  doc.addEventListener("pointerdown", pressed, true);
  doc.addEventListener("keydown", pressed, true);
  return stop;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/text/locale.js
function toLocale(tag) {
  try {
    return Intl.getCanonicalLocales(
      tag ? tag.split(/[.@]/)[0].replaceAll("_", "-") : []
    )[0];
  } catch {
  }
}
function userLocale() {
  if (typeof navigator === "undefined") {
    return void 0;
  }
  return toLocale(navigator.languages?.[0] ?? navigator.language);
}
function pageLocale(el) {
  if (typeof document === "undefined") {
    return void 0;
  }
  const lang = (el ?? document.documentElement).closest("[lang]")?.getAttribute("lang");
  return toLocale(lang) ?? userLocale();
}
function bindPageLocale(el, set) {
  const read = () => set(pageLocale(el) ?? null);
  if (el.isConnected) {
    read();
  } else {
    queueMicrotask(read);
  }
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/text/match.js
var latinLetters = "abcdefghijklmnopqrstuvwxyz";
var diacritics = /\p{Diacritic}/gu;
var latin = /\p{Script=Latin}/u;
var ascii = /^[\u0000-\u007f]*$/;
var specialCase = /^(tr|az|lt)\b/i;
function createFolder(locale) {
  const collator = new Intl.Collator(locale, {
    sensitivity: "base",
    usage: "search"
  });
  const lower = specialCase.test(locale ?? "") ? (text) => text.toLocaleLowerCase(locale) : (text) => text.toLowerCase();
  const chars = /* @__PURE__ */ new Map();
  const texts = /* @__PURE__ */ new Map();
  function foldChar(char) {
    let folded = chars.get(char);
    if (folded !== void 0) {
      return folded;
    }
    const lowered = lower(char);
    if (char < "\x80") {
      chars.set(char, lowered);
      return lowered;
    }
    const stripped = lower(char.normalize("NFD").replace(diacritics, ""));
    if (stripped.length === char.length && stripped !== lowered && collator.compare(char, stripped) === 0) {
      folded = stripped;
    } else if (latin.test(char)) {
      folded = [...latinLetters].find(
        (letter) => collator.compare(char, letter) === 0
      );
    }
    folded ??= lowered.length === char.length ? lowered : char;
    chars.set(char, folded);
    return folded;
  }
  function fold(text) {
    let folded = texts.get(text);
    if (folded !== void 0) {
      return folded;
    }
    if (ascii.test(text)) {
      folded = lower(text);
    } else {
      folded = "";
      for (const char of text) {
        folded += foldChar(char);
      }
    }
    if (texts.size > 5e4) {
      texts.clear();
    }
    texts.set(text, folded);
    return folded;
  }
  return { locale, fold };
}
var folder;
var folderVersion = 0;
var watching = false;
function userFolder() {
  if (folder) {
    return folder;
  }
  if (!watching && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    watching = true;
    window.addEventListener("languagechange", () => {
      folderVersion++;
      folder = void 0;
    });
  }
  folderVersion++;
  return folder = createFolder(userLocale());
}
var foldText = (text) => (folder ?? userFolder()).fold(text);
function leadingSpaces(text) {
  let index = 0;
  while (index < text.length && text.charCodeAt(index) <= 32) {
    index++;
  }
  return index;
}
var separatorTable = /* @__PURE__ */ (() => {
  const table = new Uint8Array(128);
  for (const char of " -_/.:,()[]@#") {
    table[char.charCodeAt(0)] = 1;
  }
  return table;
})();
var startsWord = (text, index) => index === 0 || separatorTable[text.charCodeAt(index - 1)] === 1;
function matchRanges(text, query, mode) {
  const needle = foldText(query.trim());
  if (!needle) {
    return [];
  }
  const haystack = foldText(text);
  const index = haystack.indexOf(needle);
  if (mode === "startsWith") {
    const start = leadingSpaces(haystack);
    return haystack.startsWith(needle, start) ? [{ start, end: start + needle.length }] : [];
  }
  if (index !== -1) {
    const start = mode === "fuzzy" ? wordStart(haystack, needle, index) : index;
    return [{ start, end: start + needle.length }];
  }
  return mode === "fuzzy" ? letterRanges(haystack, needle) : [];
}
function wordStart(haystack, needle, first) {
  for (let index = first; index !== -1; index = haystack.indexOf(needle, index + 1)) {
    if (startsWord(haystack, index)) {
      return index;
    }
  }
  return first;
}
function letterRanges(haystack, needle) {
  const ranges = [];
  let position2 = 0;
  for (const char of needle) {
    if (char === " ") {
      continue;
    }
    const found2 = haystack.indexOf(char, position2);
    if (found2 === -1) {
      return [];
    }
    const last = ranges.at(-1);
    if (last && last.end === found2) {
      last.end = found2 + 1;
    } else {
      ranges.push({ start: found2, end: found2 + 1 });
    }
    position2 = found2 + 1;
  }
  return ranges;
}
function matchSegments(text, ranges) {
  if (!ranges.length) {
    return [{ text, match: false }];
  }
  const segments = [];
  let position2 = 0;
  for (const { start, end } of ranges) {
    if (start > position2) {
      segments.push({ text: text.slice(position2, start), match: false });
    }
    segments.push({ text: text.slice(start, end), match: true });
    position2 = end;
  }
  if (position2 < text.length) {
    segments.push({ text: text.slice(position2), match: false });
  }
  return segments;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/text/typeahead.js
function normalize(text) {
  const folded = foldText(text);
  const length = folded.length;
  if (!length) {
    return folded;
  }
  const first = folded.charCodeAt(0);
  const last = folded.charCodeAt(length - 1);
  if (first > 32 && first < 127 && last > 32 && last < 127) {
    return folded;
  }
  return folded.trim();
}
function isTypeaheadKey(event) {
  return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
}
function collectText(node) {
  let text = "";
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 3) {
      text += child.nodeValue;
    } else if (child.nodeType === 1) {
      const element2 = child;
      if (element2.hasAttribute("hidden") || element2.hasAttribute("aria-hidden") && element2.getAttribute("aria-hidden") === "true") {
        continue;
      }
      text += element2.firstElementChild ? collectText(element2) : element2.textContent ?? "";
    }
  }
  return text;
}
function textOf(el) {
  if (el.hasAttribute("aria-hidden") && el.getAttribute("aria-hidden") === "true") {
    return "";
  }
  if (!el.firstElementChild) {
    return el.textContent ?? "";
  }
  return collectText(el);
}
function labelOf(el) {
  const text = textOf(el).replace(/\s+/g, " ").trim();
  return text || (el.getAttribute("aria-label") ?? "");
}
function searchStart(current, query) {
  return query.length === 1 ? current + 1 : Math.max(current, 0);
}
function createTypeahead(timeout = 500) {
  let query = "";
  let lastKey = "";
  let stepping = false;
  let timer;
  function reset() {
    query = "";
    lastKey = "";
    stepping = false;
    clearTimeout(timer);
  }
  function scan(labels, prefix, start) {
    const count2 = labels.length;
    for (let step = 0; step < count2; step++) {
      const index = ((start + step) % count2 + count2) % count2;
      if (normalize(labels[index]).startsWith(prefix)) {
        return index;
      }
    }
    return -1;
  }
  function search(key, labels, current) {
    if (key.length !== 1 || key === " " && !query) {
      return -1;
    }
    clearTimeout(timer);
    timer = setTimeout(reset, timeout);
    const char = normalize(key) || key;
    stepping = char === lastKey && (stepping || query.length === 1);
    lastKey = char;
    query += char;
    if (stepping) {
      const whole = scan(labels, query, Math.max(current, 0));
      return whole !== -1 ? whole : scan(labels, char, searchStart(current, char));
    }
    return scan(labels, query, searchStart(current, query));
  }
  return Object.assign(search, { reset, active: () => query.length > 0 });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-engine.js
function toListItem(entry) {
  return typeof entry === "string" ? { value: entry, label: entry } : entry;
}
var isGroup = (entry) => typeof entry === "object" && "type" in entry && entry.type === "group";
var isSeparator = (entry) => typeof entry === "object" && "type" in entry && entry.type === "separator";
function capData(data, maxVisible) {
  const result = [];
  let left = maxVisible;
  let cut = false;
  for (const entry of data) {
    if (left <= 0) {
      cut = true;
      break;
    }
    if (isGroup(entry)) {
      const items = entry.items.slice(0, left);
      left -= items.length;
      cut ||= items.length < entry.items.length;
      result.push(cut ? { ...entry, items } : entry);
    } else {
      result.push(entry);
      left -= isSeparator(entry) ? 0 : 1;
    }
  }
  if (!cut) {
    return data;
  }
  while (result.length && isSeparator(result[result.length - 1])) {
    result.pop();
  }
  return result;
}
function flattenData(data, toKey) {
  const entries = [];
  for (let index = 0; index < data.length; index++) {
    const entry = data[index];
    if (isSeparator(entry)) {
      continue;
    }
    if (isGroup(entry)) {
      const group = `group-${index}`;
      for (let childIndex = 0; childIndex < entry.items.length; childIndex++) {
        entries.push(entryOf(toListItem(entry.items[childIndex]), toKey, group));
      }
      continue;
    }
    entries.push(entryOf(toListItem(entry), toKey));
  }
  return entries;
}
function entryOf(item, toKey, group) {
  return {
    key: toKey(item.value),
    value: item.value,
    label: item.label,
    keywords: item.keywords,
    disabled: !!item.disabled,
    group
  };
}
function revealInList(el, stop) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) {
      const box = node.getBoundingClientRect();
      const layout = node.offsetHeight;
      const scale = layout > 0 && box.height > 0 && Math.abs(layout - box.height) > 0.5 ? layout / box.height : 1;
      const top = (el.getBoundingClientRect().top - box.top) * scale - node.clientTop + node.scrollTop;
      const before = parseFloat(style.scrollPaddingTop) || 0;
      const after = parseFloat(style.scrollPaddingBottom) || 0;
      const shown = scrollToShow(
        node.scrollTop,
        node.clientHeight,
        top,
        el.offsetHeight,
        before,
        after
      );
      const scrollTop = Math.min(shown, node.scrollHeight - node.clientHeight);
      if (scrollTop !== node.scrollTop) {
        node.scrollTop = scrollTop;
      }
      return;
    }
    if (node === stop) {
      return;
    }
  }
}
function createListboxEngine(config, filtering2) {
  const { store } = config;
  const focusMode = typeof config.focus === "function" ? config.focus : () => config.focus;
  const registry2 = createOrder();
  const known = /* @__PURE__ */ new Map();
  const typeahead = createTypeahead();
  const pinned = /* @__PURE__ */ new Set();
  let dataMemo;
  let emptyMemo;
  let visibleMemo;
  let composedMemo;
  let labelsVersion = 0;
  let mountsVersion = 0;
  const toLiveEntry = (item, group) => {
    const key = config.toKey(item.value);
    const baseDisabled = !!item.disabled;
    return {
      key,
      value: item.value,
      label: item.label,
      keywords: item.keywords,
      get disabled() {
        return baseDisabled || !!registry2.get(key)?.meta().disabled;
      },
      group
    };
  };
  function flatten(items) {
    const flat = [];
    for (let index = 0; index < items.length; index++) {
      const entry = items[index];
      if (isSeparator(entry)) {
        continue;
      }
      if (isGroup(entry)) {
        const group = `group-${index}`;
        for (let childIndex = 0; childIndex < entry.items.length; childIndex++) {
          flat.push(toLiveEntry(toListItem(entry.items[childIndex]), group));
        }
        continue;
      }
      flat.push(toLiveEntry(toListItem(entry)));
    }
    return flat;
  }
  const memoOf = (items, memo) => {
    if (memo?.data === items) {
      return memo;
    }
    const flat = flatten(items);
    const byKey = /* @__PURE__ */ new Map();
    for (let index = 0; index < flat.length; index++) {
      byKey.set(flat[index].key, flat[index]);
    }
    return {
      data: items,
      flat,
      byKey
    };
  };
  let indexedList;
  let indexedKeys;
  function indexOf(list, key) {
    if (indexedList !== list) {
      indexedList = list;
      indexedKeys = /* @__PURE__ */ new Map();
      for (let index = 0; index < list.length; index++) {
        const itemKey2 = list[index].key;
        if (!indexedKeys.has(itemKey2)) {
          indexedKeys.set(itemKey2, index);
        }
      }
    }
    return indexedKeys.get(key) ?? -1;
  }
  function data() {
    const items = config.items();
    if (!items) {
      return void 0;
    }
    return dataMemo = memoOf(items, dataMemo);
  }
  function emptySource() {
    const items = config.emptyItems?.();
    return items && (emptyMemo = memoOf(items, emptyMemo));
  }
  function emptyData() {
    if (!config.items() || !(config.showEmpty?.() ?? !config.query().trim())) {
      return void 0;
    }
    return emptySource();
  }
  function dataEntry(key) {
    return data()?.byKey.get(key) ?? emptySource()?.byKey.get(key);
  }
  function visibleData() {
    const source = emptyData() ?? data();
    if (!source) {
      return void 0;
    }
    const query = config.query();
    const filter = config.filter();
    const rank = config.rank?.() ?? false;
    const maxVisible = config.maxVisible?.();
    if (visibleMemo?.data !== source.data || visibleMemo.query !== query || visibleMemo.filter !== filter || visibleMemo.rank !== rank || visibleMemo.maxVisible !== maxVisible) {
      const filtered = filtering2.data(source.data, query, filter, { rank });
      const list = maxVisible === void 0 ? filtered : capData(filtered, Math.max(0, maxVisible));
      visibleMemo = {
        data: source.data,
        query,
        filter,
        rank,
        maxVisible,
        list,
        flat: list === source.data ? source.flat : flatten(list)
      };
    }
    return visibleMemo;
  }
  function matchingKeys() {
    const visible = config.query().trim() || config.maxVisible?.() !== void 0 ? visibleData() : void 0;
    return visible && (visible.keys ??= new Set(visible.flat.map(({ key }) => key)));
  }
  const dataShows = (key, keys = matchingKeys()) => !keys || keys.has(key) || !dataEntry(key);
  function warnIfShared(key, el) {
    const other = registry2.get(key)?.el;
    if (!other || other === el || !other.isConnected) {
      return;
    }
    const slot = el.getAttribute("data-slot") ?? "";
    warn(
      `Two items have the value "${key}". Give each item its own value, or arrow keys skip one and choosing it picks the other.`,
      { component: slot.replace(/-item$/, "") || "listbox" }
    );
  }
  function liveLabel(key, registered4) {
    const meta = registered4.meta();
    const label = meta.label ?? labelOf(registered4.el);
    if (meta.pinned) {
      return label;
    }
    const previous = known.get(key);
    if (previous?.label !== label) {
      known.set(key, { ...previous, label, value: meta.value });
      labelsVersion++;
    }
    return label;
  }
  function registeredEntry(key, registered4) {
    const meta = registered4.meta();
    return {
      key,
      value: meta.value,
      label: liveLabel(key, registered4),
      keywords: meta.keywords,
      // Read live, since the list is cached while an item's props change.
      get disabled() {
        return !!registered4.meta().disabled;
      },
      group: meta.group,
      pinned: meta.pinned
    };
  }
  const asked = /* @__PURE__ */ new Map();
  const indexed = /* @__PURE__ */ new Set();
  const hid = /* @__PURE__ */ new Set();
  const shows = (key, meta) => data() ? dataShows(key) : composedMatches(key, meta);
  function matches2(key, meta) {
    asked.set(key, meta);
    if (meta.index !== void 0) {
      indexed.add(key);
    } else if (indexed.size) {
      indexed.delete(key);
    }
    const shown2 = shows(key, meta);
    if (!shown2) {
      hid.add(key);
    } else if (hid.size) {
      hid.delete(key);
    }
    return shown2;
  }
  function composedMatches(key, meta) {
    const registered4 = registry2.get(key);
    const label = meta.label ?? (registered4 ? liveLabel(key, registered4) : known.get(key)?.label || (typeof meta.value === "string" ? meta.value : ""));
    return filtering2.matches(
      { value: meta.value, label, keywords: meta.keywords },
      config.query(),
      config.filter()
    );
  }
  function dataEntries(flat) {
    if (!pinned.size) {
      return flat;
    }
    const first = flat.length ? registry2.get(flat[0].key)?.el : void 0;
    const before = [];
    const after = [];
    for (const key of pinned) {
      const registered4 = registry2.get(key);
      if (!registered4?.el.isConnected) {
        continue;
      }
      const precedes = !!first?.isConnected && isAfter(registered4.el, first);
      (precedes ? before : after).push(registeredEntry(key, registered4));
    }
    return before.length || after.length ? [...before, ...flat, ...after] : flat;
  }
  function composedEntries() {
    const list = registry2.list();
    const query = config.query();
    const filter = config.filter();
    if (composedMemo?.order === list && composedMemo.query === query && composedMemo.filter === filter && composedMemo.version === labelsVersion) {
      return composedMemo.list;
    }
    const activeFilter = filter !== false && filter !== void 0 && !!query.trim();
    const result = [];
    for (let index = 0; index < list.length; index++) {
      const registered4 = list[index];
      const entry = registeredEntry(registered4.key, registered4);
      if (!activeFilter || entry.pinned || filtering2.matches(
        { value: entry.value, label: entry.label, keywords: entry.keywords },
        query,
        filter
      )) {
        result.push(entry);
      }
    }
    composedMemo = {
      order: list,
      query,
      filter,
      version: labelsVersion,
      list: result
    };
    return result;
  }
  function entries() {
    const visible = visibleData();
    if (visible) {
      return dataEntries(visible.flat);
    }
    return composedEntries();
  }
  const disabled = (entry) => entry.disabled || !!config.blocked?.(entry);
  function find(key) {
    if (key === null) {
      return void 0;
    }
    const fromData = dataEntry(key);
    if (fromData) {
      return fromData;
    }
    const registered4 = registry2.get(key);
    if (registered4) {
      return registeredEntry(key, registered4);
    }
    const remembered = known.get(key);
    if (remembered) {
      return {
        key,
        value: remembered.value,
        label: remembered.label,
        disabled: false
      };
    }
  }
  let frame = 0;
  function reveal(el, focus, rerendering = false) {
    if (focusMode() === "real" && focus && config.active()) {
      el.focus({ preventScroll: true });
    }
    if (config.keepInView?.() === false) {
      return;
    }
    if (rerendering && typeof requestAnimationFrame === "function") {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        const key = store.get().highlighted;
        const current = key === null ? void 0 : registry2.get(key)?.el;
        if (current?.isConnected) {
          reveal(current, false);
        }
      });
      return;
    }
    revealInList(el, (config.scrollRoot ?? config.container)?.());
  }
  let shown = null;
  let listedQuery;
  let listedItems;
  function highlight(key, { focus = true, event } = {}) {
    store.set({ highlighted: key });
    if (config.onHighlight || config.onLastReached) {
      const list = entries();
      const index = key === null ? -1 : indexOf(list, key);
      config.onHighlight?.(key, index, event);
      if (config.onLastReached && index !== -1) {
        let last = list.length - 1;
        if (config.skipDisabled) {
          while (last > 0 && list[last].disabled) {
            last--;
          }
        }
        if (index === last) {
          config.onLastReached();
        }
      }
    }
    if (key === null) {
      return;
    }
    const el = registry2.get(key)?.el;
    if (el?.isConnected) {
      shown = key;
      const query = config.query();
      const items = config.items();
      const rerendering = query !== listedQuery || items !== listedItems;
      listedQuery = query;
      listedItems = items;
      reveal(el, focus, rerendering);
    }
  }
  function stepKey(step, { loop = config.loop() && Math.abs(Number(step)) === 1 } = {}) {
    const all = entries();
    const count2 = all.length;
    if (!count2) {
      return void 0;
    }
    const current = store.get().highlighted;
    if (!config.skipDisabled) {
      const index2 = current === null ? -1 : indexOf(all, current);
      if (index2 !== -1 || typeof step !== "number") {
        return all[moveIndex(index2, step, count2, loop)].key;
      }
      return all[step > 0 ? 0 : count2 - 1].key;
    }
    if (step === "first") {
      for (let index2 = 0; index2 < count2; index2++) {
        if (!all[index2].disabled) {
          return all[index2].key;
        }
      }
      return void 0;
    }
    if (step === "last") {
      for (let index2 = count2 - 1; index2 >= 0; index2--) {
        if (!all[index2].disabled) {
          return all[index2].key;
        }
      }
      return void 0;
    }
    const currentIndex = current === null ? -1 : indexOf(all, current);
    if (currentIndex === -1) {
      if (step > 0) {
        for (let index2 = 0; index2 < count2; index2++) {
          if (!all[index2].disabled) {
            return all[index2].key;
          }
        }
      } else {
        for (let index2 = count2 - 1; index2 >= 0; index2--) {
          if (!all[index2].disabled) {
            return all[index2].key;
          }
        }
      }
      return void 0;
    }
    if (step === 1) {
      for (let index2 = currentIndex + 1; index2 < count2; index2++) {
        if (!all[index2].disabled) {
          return all[index2].key;
        }
      }
      if (loop) {
        for (let index2 = 0; index2 <= currentIndex; index2++) {
          if (!all[index2].disabled) {
            return all[index2].key;
          }
        }
        return void 0;
      }
      if (!all[currentIndex].disabled) {
        return all[currentIndex].key;
      }
      for (let index2 = 0; index2 < currentIndex; index2++) {
        if (!all[index2].disabled) {
          return all[currentIndex].key;
        }
      }
      return void 0;
    }
    if (step === -1) {
      for (let index2 = currentIndex - 1; index2 >= 0; index2--) {
        if (!all[index2].disabled) {
          return all[index2].key;
        }
      }
      if (loop) {
        for (let index2 = count2 - 1; index2 >= currentIndex; index2--) {
          if (!all[index2].disabled) {
            return all[index2].key;
          }
        }
        return void 0;
      }
      if (!all[currentIndex].disabled) {
        return all[currentIndex].key;
      }
      for (let index2 = currentIndex + 1; index2 < count2; index2++) {
        if (!all[index2].disabled) {
          return all[currentIndex].key;
        }
      }
      return void 0;
    }
    const list = [];
    let index = -1;
    let before = 0;
    for (let i = 0; i < count2; i++) {
      if (!all[i].disabled) {
        if (i === currentIndex) {
          index = list.length;
        } else if (i < currentIndex) {
          before++;
        }
        list.push(all[i]);
      }
    }
    if (!list.length) {
      return void 0;
    }
    if (index !== -1) {
      return list[moveIndex(index, step, list.length, loop)].key;
    }
    if (!loop && before === (step > 0 ? list.length : 0)) {
      return all[currentIndex].key;
    }
    return list[moveIndex(step > 0 ? before - 1 : before, step, list.length, loop)].key;
  }
  function move(step, event) {
    const key = stepKey(step);
    if (key !== void 0) {
      highlight(key, { event });
    }
  }
  function search(char, from) {
    const list = entries().filter((entry) => !entry.pinned);
    const found2 = typeahead(
      char,
      list.map((entry) => disabled(entry) ? "" : entry.label),
      list.findIndex((entry) => entry.key === from)
    );
    return found2 === -1 ? void 0 : list[found2];
  }
  function focusLost2(el) {
    const doc = el.ownerDocument;
    return !doc.activeElement || doc.activeElement === doc.body;
  }
  let moves2;
  let observedParents;
  function observeParent(parent) {
    if (typeof MutationObserver === "undefined") {
      return;
    }
    if (!moves2) {
      moves2 = new MutationObserver(moved);
    }
    if (!observedParents) {
      observedParents = /* @__PURE__ */ new WeakSet();
    }
    if (!observedParents.has(parent)) {
      observedParents.add(parent);
      moves2.observe(parent, { childList: true });
    }
  }
  function moved() {
    const key = store.get().highlighted;
    const el = key === null ? void 0 : registry2.get(key)?.el;
    if (el?.isConnected && focusLost2(el)) {
      reveal(el, true);
    }
  }
  let pendingMounts;
  let pendingLeaves;
  function flushMounts() {
    const batch = pendingMounts;
    pendingMounts = void 0;
    if (!batch) {
      return;
    }
    for (let index = 0; index < batch.length; index++) {
      const entry = batch[index];
      if (registry2.get(entry.key) !== entry || !entry.el.isConnected) {
        continue;
      }
      liveLabel(entry.key, entry);
      if (store.get().highlighted === entry.key && shown !== entry.key) {
        shown = entry.key;
        reveal(entry.el, false);
      }
      if (entry.el.parentNode) {
        observeParent(entry.el.parentNode);
      }
    }
  }
  function flushLeaves() {
    const batch = pendingLeaves;
    pendingLeaves = void 0;
    if (!batch) {
      return;
    }
    for (let index = 0; index < batch.length; index++) {
      left(batch[index][0], batch[index][1]);
    }
  }
  let unwatchReturn;
  config.onDestroy?.(() => unwatchReturn?.());
  function focusWhenMounted(key, el) {
    const shouldFocus = () => store.get().highlighted === key && config.active();
    if (focusMode() !== "real" || !shouldFocus() || el.ownerDocument.activeElement === el) {
      return;
    }
    queueMicrotask(() => {
      if (shouldFocus() && el.isConnected) {
        unwatchReturn?.();
        reveal(el, true);
      }
    });
  }
  function register2(key, el, meta) {
    mountsVersion++;
    if (dev) {
      warnIfShared(key, el);
    }
    if (listedQuery === void 0) {
      listedQuery = config.query();
      listedItems = config.items();
    }
    const entry = { key, el, meta };
    const remove = registry2.add(entry);
    const current = meta();
    if (current.index !== void 0) {
      indexed.add(key);
    }
    if (current.pinned) {
      pinned.add(key);
    } else {
      const previous = known.get(key);
      if (current.label !== void 0 && previous?.label !== current.label) {
        labelsVersion++;
      }
      known.set(key, {
        ...previous,
        label: current.label ?? previous?.label ?? "",
        value: current.value,
        keywords: current.keywords,
        group: current.group
      });
    }
    if (!pendingMounts) {
      pendingMounts = [entry];
      queueMicrotask(flushMounts);
    } else {
      pendingMounts.push(entry);
    }
    config.onRegister?.(key);
    focusWhenMounted(key, el);
    return () => {
      if (registry2.get(key) !== entry) {
        return;
      }
      remove();
      mountsVersion++;
      pinned.delete(key);
      if (!registry2.size()) {
        moves2?.disconnect();
        observedParents = void 0;
      }
      config.onRegister?.(key);
      if (!pendingLeaves) {
        pendingLeaves = [[key, el]];
        queueMicrotask(flushLeaves);
      } else {
        pendingLeaves.push([key, el]);
      }
    };
  }
  function left(key, el) {
    if (registry2.get(key) || store.get().highlighted !== key) {
      return;
    }
    const lost = focusMode() === "real" && config.active() && focusLost2(el);
    if (dataEntry(key)) {
      if (lost) {
        awaitReturn(key, el);
      }
      return;
    }
    store.set({ highlighted: null });
    config.onHighlight?.(null, -1);
    if (lost) {
      config.container?.()?.focus({ preventScroll: true });
    }
  }
  function awaitReturn(key, el) {
    unwatchReturn?.();
    unwatchReturn = watchMoveWait(el, () => {
      unwatchReturn = void 0;
      if (store.get().highlighted === key) {
        store.set({ highlighted: null });
        config.onHighlight?.(null, -1);
      }
    });
  }
  return {
    entries,
    visibleData,
    // Every data item, whatever the query. Undefined for composed items.
    dataItems: () => data()?.flat,
    find,
    disabled,
    // Whether an item is disabled by itself, which keys and the pointer pass
    // over. A `blocked` item can't be chosen but stays reachable.
    isItemDisabled: (key) => !!find(key)?.disabled,
    highlight,
    move,
    stepKey,
    // The first item that can be chosen, for highlighting the best match.
    firstEnabled: () => entries().find((entry) => !entry.pinned && !disabled(entry))?.key,
    search,
    register: register2,
    typing: () => typeahead.active(),
    resetTyping: () => typeahead.reset(),
    // The label of an item, from data, a mounted item, or one that was mounted before.
    labelOf(key) {
      const fromData = dataEntry(key);
      if (fromData) {
        return fromData.label;
      }
      const registered4 = registry2.get(key);
      if (registered4) {
        return liveLabel(key, registered4);
      }
      return known.get(key)?.label;
    },
    valueOf(key) {
      const fromData = dataEntry(key);
      if (fromData) {
        return fromData.value;
      }
      return registry2.get(key)?.meta().value ?? known.get(key)?.value;
    },
    matches: matches2,
    // What each item shows from the list as a whole: "-" while hidden, the
    // list's size when placed by `index`, then `more` (like "s" when selected).
    // Empty entries are omitted so unchanged items stay absent.
    listing(more, selectedKeys2, previous) {
      const keys = data() ? matchingKeys() : void 0;
      const filtering22 = !!keys || !data() && !!config.query().trim();
      if (!filtering22 && (!more || selectedKeys2 !== void 0)) {
        if (!indexed.size && (!selectedKeys2 || !selectedKeys2.length)) {
          return emptyListing;
        }
        const listing2 = {};
        if (indexed.size) {
          const size2 = String(entries().length);
          const selected = selectedKeys2?.length ? new Set(selectedKeys2) : void 0;
          for (const key of indexed) {
            const meta = asked.get(key) ?? registry2.get(key)?.meta();
            if (meta?.index !== void 0) {
              listing2[key] = selected?.has(key) ? `${size2}s` : size2;
            } else {
              indexed.delete(key);
            }
          }
        }
        if (selectedKeys2) {
          for (let index = 0; index < selectedKeys2.length; index++) {
            const key = selectedKeys2[index];
            if (typeof listing2[key] !== "string") {
              listing2[key] = "s";
            }
          }
        }
        return listing2;
      }
      const listing = {};
      const seen = /* @__PURE__ */ new Set();
      let size;
      const shown2 = filtering22 && !keys ? new Set(composedEntries().map((entry) => entry.key)) : void 0;
      const add = (key, item, latest) => {
        if (seen.has(key)) {
          return;
        }
        seen.add(key);
        const registered4 = registry2.get(key);
        const meta = latest ? item : registered4?.meta() ?? item;
        const matched = keys ? dataShows(key, keys) : !shown2 || shown2.has(key) || !registered4?.el.isConnected && composedMatches(key, meta);
        let entry = matched ? "" : "-";
        if (meta.index !== void 0) {
          entry += size ??= entries().length;
        }
        if (more) {
          entry += more(key, meta.value);
        }
        if (entry || hid.size && hid.delete(key) && typeof previous?.[key] !== "string") {
          listing[key] = entry;
        }
      };
      for (const [key, item] of asked) {
        add(key, item, true);
      }
      for (const [key, item] of known) {
        add(key, item, false);
      }
      const items = data()?.flat;
      if (items) {
        for (let index = 0; index < items.length; index++) {
          const entry = items[index];
          add(entry.key, entry, false);
        }
      }
      const emptyItems = emptySource()?.flat;
      if (emptyItems) {
        for (let index = 0; index < emptyItems.length; index++) {
          const entry = emptyItems[index];
          add(entry.key, entry, false);
        }
      }
      return listing;
    },
    // Everything the listing depends on besides a component's own state, like
    // the selected value. The listing changes only when one of these does. A
    // data list's entries don't depend on which items are mounted or on their
    // labels, only on its pinned items, which count toward its size. So rows
    // scrolling into a virtualized list don't make it list every item again.
    listingInputs: () => [
      config.items() ? pinned.size : mountsVersion,
      config.items() ? 0 : labelsVersion,
      config.query(),
      config.filter(),
      config.items(),
      config.emptyItems?.(),
      config.showEmpty?.(),
      config.rank?.(),
      config.maxVisible?.()
    ],
    // The keys of the items that match and can be chosen, in one group or in
    // all, leaving out pinned entries. For selecting all of them at once.
    selectable(group) {
      const keys = [];
      for (const entry of entries()) {
        if (entry.pinned || entry.disabled) {
          continue;
        }
        if (group !== void 0 && (registry2.get(entry.key)?.meta().group ?? entry.group) !== group) {
          continue;
        }
        keys.push(entry.key);
      }
      return keys;
    },
    // How many items match, leaving out pinned entries like a create option.
    count() {
      let count2 = 0;
      for (const entry of entries()) {
        if (!entry.pinned) {
          count2++;
        }
      }
      return count2;
    },
    // Whether any item of a composed group matches.
    groupMatches(group) {
      if (data() || !config.query().trim()) {
        return true;
      }
      return registry2.list().some(
        (registered4) => registered4.meta().group === group && composedMatches(registered4.key, registered4.meta())
      );
    },
    element: (key) => registry2.get(key)?.el,
    // Counts every label change, so a part showing a label can re-render.
    labelsVersion: () => labelsVersion,
    // Remembers a label, like the one an item had when it was chosen.
    remember(key, label, value, keywords) {
      const current = known.get(key);
      const words = current?.keywords;
      const sameText = current?.label === label && (!keywords || words?.length === keywords.length && keywords.every((word, index) => word === words[index]));
      if (current && sameText) {
        if (current.value !== value) {
          known.set(key, { ...current, value });
        }
        return;
      }
      known.set(key, {
        ...current,
        label,
        value,
        ...keywords && { keywords }
      });
      labelsVersion++;
    }
  };
}
var emptyListing = Object.freeze({});
var highlightable = (listbox, key) => listbox.entries().find(
  (entry) => entry.key === key && !entry.pinned && !listbox.disabled(entry)
);
function highlightFromCode(listbox, key, current) {
  if (key === current || key !== null && !highlightable(listbox, key)) {
    return false;
  }
  listbox.highlight(key);
  return true;
}
function highlightedValue(listbox, key) {
  const entry = listbox.find(key);
  return entry && !entry.pinned ? entry.value ?? null : null;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox.js
function textMatchesNeedle(text, needle, mode) {
  const haystack = foldText(text);
  return mode === "startsWith" ? haystack.startsWith(needle, leadingSpaces(haystack)) : haystack.includes(needle);
}
function itemMatchesNeedle(item, needle, mode) {
  if (textMatchesNeedle(item.label, needle, mode)) {
    return true;
  }
  const keywords = item.keywords;
  if (keywords) {
    for (let index = 0; index < keywords.length; index++) {
      if (textMatchesNeedle(keywords[index], needle, mode)) {
        return true;
      }
    }
  }
  return false;
}
function itemScore(item, query, filter) {
  if (filter === false || filter === void 0 || !query.trim()) {
    return 1;
  }
  if (typeof filter === "function") {
    const result = filter(item, query);
    return typeof result === "number" ? Math.max(0, result) : result ? 1 : 0;
  }
  const needle = foldText(query.trim());
  return !needle || itemMatchesNeedle(item, needle, filter) ? 1 : 0;
}
function itemMatches(item, query, filter) {
  return itemScore(item, query, filter) > 0;
}
function filterData(data, query, filter, { rank = false } = {}) {
  if (filter === false || filter === void 0) {
    return data;
  }
  const trimmed = query.trim();
  if (!trimmed) {
    return data;
  }
  if (rank) {
    return rankData(data, query, trimmed, filter);
  }
  const needle = typeof filter === "function" ? "" : foldText(trimmed);
  if (typeof filter !== "function" && !needle) {
    return data;
  }
  const matchesEntry = (entry) => {
    if (typeof filter === "function") {
      const result2 = filter(toListItem(entry), query);
      return typeof result2 === "number" ? result2 > 0 : !!result2;
    }
    return typeof entry === "string" ? textMatchesNeedle(entry, needle, filter) : itemMatchesNeedle(entry, needle, filter);
  };
  const result = [];
  let separator;
  const keep2 = (entry) => {
    if (separator && result.length) {
      result.push(separator);
    }
    separator = void 0;
    result.push(entry);
  };
  for (let index = 0; index < data.length; index++) {
    const entry = data[index];
    if (isSeparator(entry)) {
      separator = entry;
      continue;
    }
    if (isGroup(entry)) {
      const items = [];
      for (let childIndex = 0; childIndex < entry.items.length; childIndex++) {
        const child = entry.items[childIndex];
        if (matchesEntry(child)) {
          items.push(child);
        }
      }
      if (items.length) {
        keep2({ ...entry, items });
      }
      continue;
    }
    if (matchesEntry(entry)) {
      keep2(entry);
    }
  }
  return result;
}
var byScore = (a, b) => b.score - a.score;
function rankData(data, query, trimmed, filter) {
  const needle = typeof filter === "function" ? "" : foldText(trimmed);
  const scoreEntry = (entry) => {
    if (typeof filter === "function") {
      const result2 = filter(toListItem(entry), query);
      return typeof result2 === "number" ? Math.max(0, result2) : result2 ? 1 : 0;
    }
    if (!needle) {
      return 1;
    }
    return (typeof entry === "string" ? textMatchesNeedle(entry, needle, filter) : itemMatchesNeedle(entry, needle, filter)) ? 1 : 0;
  };
  const ranked = [];
  let ordered2 = true;
  let previousScore = Infinity;
  let separator;
  const keep2 = (entry, score) => {
    if (score > previousScore) {
      ordered2 = false;
    }
    previousScore = score;
    ranked.push({
      entry,
      score,
      separator: ranked.length ? separator : void 0
    });
    separator = void 0;
  };
  for (let index = 0; index < data.length; index++) {
    const entry = data[index];
    if (isSeparator(entry)) {
      separator = entry;
      continue;
    }
    if (isGroup(entry)) {
      const items = [];
      let groupOrdered = true;
      let groupPrevious = Infinity;
      for (let childIndex = 0; childIndex < entry.items.length; childIndex++) {
        const child = entry.items[childIndex];
        const score2 = scoreEntry(child);
        if (score2 > 0) {
          if (score2 > groupPrevious) {
            groupOrdered = false;
          }
          groupPrevious = score2;
          items.push({ entry: child, score: score2 });
        }
      }
      if (!items.length) {
        continue;
      }
      if (!groupOrdered) {
        items.sort(byScore);
      }
      const entries = [];
      for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
        entries.push(items[itemIndex].entry);
      }
      keep2({ ...entry, items: entries }, items[0].score);
      continue;
    }
    const score = scoreEntry(entry);
    if (score > 0) {
      keep2(entry, score);
    }
  }
  if (!ordered2) {
    ranked.sort(byScore);
    const result2 = [];
    for (let index = 0; index < ranked.length; index++) {
      result2.push(ranked[index].entry);
    }
    return result2;
  }
  const result = [];
  for (let index = 0; index < ranked.length; index++) {
    const item = ranked[index];
    if (item.separator) {
      result.push(item.separator);
    }
    result.push(item.entry);
  }
  return result;
}
var filtering = { data: filterData, matches: itemMatches };
function createFilteredListbox(config) {
  return createListboxEngine(config, filtering);
}
function filterAttribute(modes, fallback) {
  return (attribute) => {
    if (attribute === null) {
      return void 0;
    }
    if (attribute === "false") {
      return false;
    }
    return modes.includes(attribute) ? attribute : fallback;
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/text/name-check-stub.js
function checkName(_el, _part, _from) {
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/item-icon.js
init_style();
var marks = /* @__PURE__ */ new WeakMap();
function mark(el, attribute) {
  let counts = marks.get(el);
  if (!counts) {
    marks.set(el, counts = {});
  }
  counts[attribute] = (counts[attribute] ?? 0) + 1;
  if (counts[attribute] === 1) {
    el.setAttribute(attribute, "");
  }
  return () => {
    counts[attribute]--;
    if (counts[attribute] === 0) {
      el.removeAttribute(attribute);
    }
  };
}
var mirrorRule = "@layer ui-sdk{:where([data-mirror][aria-hidden]){display:inline-block}:where([data-mirror][aria-hidden]:dir(rtl)){scale:-1 1}}";
function addMirrorRule(doc) {
  writeStyle(doc, "ui-sdk-mirror", mirrorRule);
}
function placeIcon(el, placement2, subscribe2, found2) {
  let unmarkItem;
  let unmarkList;
  let unsubscribe;
  let active2 = true;
  const place2 = () => {
    const item = el.parentElement?.closest(placement2.item);
    if (!item) {
      return false;
    }
    if (!unmarkItem) {
      unmarkItem = mark(item, "data-has-icon");
      found2(item);
    }
    if (!placement2.list) {
      return true;
    }
    const list = item.parentElement?.closest(placement2.list);
    if (list) {
      unmarkList = mark(list, "data-has-icons");
    }
    return !!list;
  };
  const placeOnChange = () => {
    if (!place2()) {
      return;
    }
    unsubscribe?.();
    unsubscribe = void 0;
  };
  if (!place2()) {
    queueMicrotask(() => {
      if (active2 && !place2()) {
        unsubscribe = subscribe2(placeOnChange);
      }
    });
  }
  return () => {
    active2 = false;
    unsubscribe?.();
    unmarkItem?.();
    unmarkList?.();
  };
}
function itemIconPart(placement2) {
  return {
    // An icon's id is made for it, and its item is the one it's inside.
    props: {
      mirror: "boolean",
      id: "id",
      item: { kind: "string", from: "item.value" }
    },
    state: (state, { props }) => ({ mirror: !!props.mirror }),
    attrs: (state, { props }) => ({
      "aria-hidden": "true",
      "data-mirror": props.mirror ? "" : void 0
    }),
    bind(el, { api, props, id, store }) {
      addMirrorRule(el.ownerDocument);
      const found2 = (item) => dev && queueMicrotask(() => {
        if (item.isConnected) {
          checkName(item, "An item with only an icon", {
            component: placement2.component,
            id
          });
        }
      });
      const other = placement2.subscribe?.(api);
      const subscribe2 = (listener) => {
        const offs = [store.subscribe(listener), other?.(listener)];
        return () => offs.forEach((off) => off?.());
      };
      const unplace = placeIcon(el, placement2, subscribe2, found2);
      const unregister = placement2.register?.(el, { api, props });
      return () => {
        unplace();
        unregister?.();
      };
    }
  };
}
function createItemIcons(store) {
  const icons = /* @__PURE__ */ new Map();
  let queued3 = false;
  const changed2 = () => {
    if (queued3) {
      return;
    }
    queued3 = true;
    queueMicrotask(() => {
      queued3 = false;
      store.set({ icons: store.get().icons + 1 });
    });
  };
  return {
    /** The icon element of an item. */
    get: (key) => icons.get(key),
    /** Remembers an item's icon until another replaces it. `keep` copies it when it leaves. */
    register(key, icon, keep2) {
      icons.set(key, icon);
      changed2();
      return () => {
        if (icons.get(key) === icon && keep2) {
          icons.set(key, keep2(icon));
        }
      };
    }
  };
}
function itemIconsFeature(placement2) {
  return {
    slots: {
      "item-icon": itemIconPart(placement2),
      "value-icon": valueIconPart()
    },
    extend(api) {
      api.internal.hooks.icons = createItemIcons(api.internal.store);
    }
  };
}
var keepCopy = (icon) => icon.cloneNode(true);
var optionIcon = { item: '[role="option"]', list: '[role="listbox"]' };
function rememberIcon(el, { api, props }) {
  return props.item === void 0 ? () => {
  } : api.internal.icons.register(props.item, el, keepCopy);
}
function selectedIcon(api) {
  const keys = api.internal.selection.keys();
  return keys.length === 1 ? api.internal.icons.get(keys[0]) : void 0;
}
function copyIcon(icon, into) {
  into.replaceChildren(
    ...Array.from(icon?.childNodes ?? [], (node) => node.cloneNode(true))
  );
  into.toggleAttribute("data-mirror", !!icon?.hasAttribute("data-mirror"));
}
function valueIconPart() {
  return {
    present: (state, { api }) => selectedIcon(api) !== void 0,
    attrs: () => ({ "aria-hidden": "true" }),
    bind(el, { api, store }) {
      let shown;
      const write = () => {
        const icon = selectedIcon(api);
        if (icon === shown) {
          return;
        }
        shown = icon;
        copyIcon(icon, el);
      };
      write();
      return store.subscribe(write);
    }
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-search.js
init_announce();
function describeList(change) {
  if (change.type === "removed") {
    return `${change.label} removed`;
  }
  if (change.loading) {
    return "Loading";
  }
  if (!change.count) {
    return "No results";
  }
  return change.count === 1 ? "1 result" : `${change.count} results`;
}
function matchMode(filter) {
  return filter === "contains" || filter === "startsWith" || filter === "fuzzy" ? filter : void 0;
}
var unmatched = (text) => ({
  segments: [{ text, match: false }],
  matched: false
});
function itemTextPart() {
  const memo = /* @__PURE__ */ new WeakMap();
  const stateOf = (api, key, text) => {
    const { matchQuery, matchMode: mode } = api.internal;
    const query = mode() ? matchQuery() : "";
    let cache = memo.get(api);
    if (!cache) {
      memo.set(api, cache = /* @__PURE__ */ new Map());
    }
    const last = cache.get(key);
    if (last && last.text === text && last.query === query) {
      return last.state;
    }
    const ranges = query.trim() ? matchRanges(text, query, mode()) : [];
    const state = ranges.length ? { segments: matchSegments(text, ranges), matched: true } : last && !last.state.matched && last.text === text ? last.state : unmatched(text);
    cache.set(key, { text, query, state });
    return state;
  };
  return {
    // Internal: passed by renderers. Its id is made for it.
    props: { text: "string", write: "boolean", id: "id" },
    state: (state, { api, key, props }) => stateOf(api, key, props.text),
    attrs: (state, { api, key, props }) => ({
      "data-matched": stateOf(api, key, props.text).matched ? "" : void 0
    }),
    bind(el, { api, key, props, store }) {
      if (!props.write) {
        return;
      }
      let written;
      const write = () => {
        const next2 = stateOf(api, key, props.text);
        if (next2 === written) {
          return;
        }
        written = next2;
        el.replaceChildren(
          ...next2.segments.map(({ text, match }) => {
            if (!match) {
              return text;
            }
            const mark2 = el.ownerDocument.createElement("mark");
            mark2.textContent = text;
            return mark2;
          })
        );
      };
      write();
      const unsubscribe = store.subscribe(write);
      return () => {
        unsubscribe();
        el.textContent = props.text;
      };
    }
  };
}
var opensIntoList = (event) => !!event && trusted(event) && sourceOf(event) === "virtual";
var ANNOUNCE_DELAY = 500;
function announceResults({
  store,
  query,
  count: count2,
  loading: loading2,
  shown,
  silent,
  empty,
  announcement
}) {
  let timer;
  let previousQuery = query();
  let previousLoading = loading2();
  let waiting = false;
  const say = () => {
    timer = void 0;
    if (!shown() || silent() || !query().trim()) {
      return;
    }
    const change = {
      type: "results",
      count: count2(),
      query: query(),
      loading: loading2()
    };
    if (!change.count && !change.loading && empty()) {
      waiting = false;
      return;
    }
    const message = (announcement() ?? describeList)(change);
    if (message) {
      announce(message);
    }
    waiting = change.loading;
  };
  store.subscribe(() => {
    const next2 = query();
    const nowLoading = loading2();
    const typed = next2 !== previousQuery;
    const arrived = previousLoading && !nowLoading && waiting;
    previousQuery = next2;
    previousLoading = nowLoading;
    if (!typed && !arrived) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(say, ANNOUNCE_DELAY);
  });
}
function createLoadMore({
  count: count2,
  query,
  status,
  onLoadMore
}) {
  let requestedAt = -1;
  let requestedFor = "";
  function reached() {
    const load2 = onLoadMore();
    const current = status();
    if (!load2 || current === "loading") {
      return;
    }
    if (count2() === requestedAt && query() === requestedFor && current !== "error") {
      return;
    }
    requestedAt = count2();
    requestedFor = query();
    load2();
  }
  function bind2(el) {
    const onScroll = (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      if (target.scrollTop + target.clientHeight >= target.scrollHeight - 40) {
        reached();
      }
    };
    el.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => el.removeEventListener("scroll", onScroll, { capture: true });
  }
  return { reached, bind: bind2 };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/focus/press-keeps-focus.js
init_events();
var fields = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
var touchPressWait = 1e3;
function holdFocus(event, { el }) {
  const field = event.target.closest(fields);
  if (field && !field.contains(el ?? null)) {
    return;
  }
  event.preventDefault();
}
var pressKeepsFocus = { pointerdown: holdFocus, mousedown: holdFocus };
function createTouchPress() {
  let stop;
  let held5;
  function cancel() {
    stop?.();
    stop = void 0;
    held5 = void 0;
  }
  function end() {
    const leave2 = held5;
    cancel();
    if (leave2) {
      setTimeout(leave2);
    }
  }
  return {
    start(event) {
      if (event.pointerType !== "touch") {
        return;
      }
      const doc = event.target.ownerDocument;
      const offs = ["click", "pointercancel", "pointerdown"].map(
        (type) => on(doc, type, end, { capture: true })
      );
      stop = () => offs.forEach((off) => off());
    },
    // Runs `leave` once the touch press in progress ends, and says whether one is.
    hold(leave2) {
      if (!stop) {
        return false;
      }
      held5 = leave2;
      const timer = setTimeout(end, touchPressWait);
      const unlisten2 = stop;
      stop = () => {
        unlisten2();
        clearTimeout(timer);
      };
      return true;
    },
    cancel
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-keys.js
var SELECT_ALL = "\0select-all";
var selectAllKey = (group) => group === void 0 ? SELECT_ALL : `${SELECT_ALL}:${group}`;
var isSelectAll = (key) => key.startsWith(SELECT_ALL);
function optionId(id, key) {
  if (!key.startsWith("\0")) {
    return `${id}-option-${idPart(key)}`;
  }
  return `${id}-${key.slice(1).replace(/[^\w-]/g, "-")}`;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-value.js
function listOf(value) {
  return Array.isArray(value) ? value : value === null || value === void 0 ? [] : [value];
}
var holds = (memo, value) => Array.isArray(value) ? sameValue(memo.values, value) : memo.value === value;
function createValueSelection(config) {
  const { store, options, listbox, toKey, onDestroy } = config;
  let keysMemo;
  let labelsQueued = false;
  let learned = false;
  let lastLabels = [];
  let restoring2;
  let stopWaiting;
  let filling = false;
  onDestroy(stopRestoring);
  deriveFromOptions(
    { store },
    ["value", "initial"],
    (synced, state, next2) => {
      if (synced.multiple === void 0 || synced.multiple === state.multiple) {
        return;
      }
      const shaped = (value) => synced.multiple ? listOf(value) : Array.isArray(value) ? value[0] ?? null : value;
      return {
        initial: shaped(state.initial),
        ...next2.value === void 0 && { value: shaped(state.value) }
      };
    }
  );
  function memoFor(value) {
    const given = options();
    const { itemToValue } = given;
    const waiting = restoring2?.value === value ? restoring2 : void 0;
    const memo = keysMemo?.restoring === waiting ? keysMemo : void 0;
    if (memo && memo.value === value && memo.options === given) {
      return memo;
    }
    if (memo && memo.itemToValue === itemToValue && holds(memo, value)) {
      memo.value = value;
      memo.options = given;
      return memo;
    }
    const values2 = [...listOf(value)];
    const keys2 = values2.map(
      (item, index) => waiting?.keys.get(index) ?? toKey(item)
    );
    return keysMemo = {
      value,
      options: given,
      itemToValue,
      values: values2,
      keys: keys2,
      set: new Set(keys2),
      restoring: waiting
    };
  }
  function stopRestoring() {
    stopWaiting?.();
    stopWaiting = restoring2 = void 0;
  }
  function fillArrived() {
    const current = restoring2;
    if (!current) {
      return;
    }
    if (store.get().value !== current.value) {
      return stopRestoring();
    }
    const values2 = [...listOf(current.value)];
    const keys2 = new Map(current.keys);
    for (const [index, key] of current.keys) {
      const value2 = listbox.valueOf(key);
      if (value2 === void 0) {
        continue;
      }
      values2[index] = value2;
      keys2.delete(index);
    }
    if (keys2.size === current.keys.size) {
      return;
    }
    const value = Array.isArray(current.value) ? values2 : values2[0];
    if (keys2.size) {
      restoring2 = { value, keys: keys2 };
    } else {
      stopRestoring();
    }
    filling = true;
    try {
      store.set({ value });
    } finally {
      filling = false;
    }
  }
  const values = () => memoFor(store.get().value).values;
  const keys = () => memoFor(store.get().value).keys;
  function isSelected(key, itemValue) {
    const equal = options().isItemEqualToValue;
    if (equal && itemValue !== void 0) {
      return values().some((value) => equal(itemValue, value));
    }
    return memoFor(store.get().value).set.has(key);
  }
  function labelOf2(value) {
    const itemToLabel = options().itemToLabel;
    if (itemToLabel) {
      return itemToLabel(value);
    }
    const label = listbox.labelOf(toKey(value));
    if (label !== void 0) {
      return label;
    }
    return typeof value === "string" ? value : toKey(value);
  }
  function queueLabels() {
    if (labelsQueued) {
      return;
    }
    labelsQueued = true;
    queueMicrotask(() => {
      labelsQueued = false;
      store.set({ labels: listbox.labelsVersion() });
    });
  }
  const unlabeled = () => keys().filter((key) => listbox.labelOf(key) === void 0);
  return {
    values,
    keys,
    // The keys of a value, for attributes that render from a state snapshot.
    keysOf: (value) => memoFor(value).keys,
    isSelected,
    labelOf: labelOf2,
    // Each value's label, the same list while nothing changed, so a part that reads it doesn't re-render.
    labels() {
      const next2 = values().map(labelOf2);
      if (next2.length !== lastLabels.length || next2.some((label, index) => label !== lastLabels[index])) {
        lastLabels = next2;
      }
      return lastLabels;
    },
    queueLabels,
    // Learns the labels of values whose items aren't mounted, like on the
    // server or in a closed list, from the items among an adapter's children,
    // so a label that changes while closed still shows.
    learn(find) {
      if (options().itemToLabel) {
        return false;
      }
      const unmounted = new Set(keys().filter((key) => !listbox.element(key)));
      if (!unmounted.size) {
        return false;
      }
      const version = listbox.labelsVersion();
      for (const { value, label } of find(unmounted)) {
        listbox.remember(toKey(value), label, value);
      }
      const changed2 = listbox.labelsVersion() !== version;
      if (changed2 && learned) {
        queueLabels();
      }
      learned = true;
      return changed2;
    },
    // Whether a closed list must mount its items hidden for the value: for a
    // label only its item knows, or for a value icon in the page, which copies
    // its item's icon. Not for a label the root found among its children.
    needsItems: (hasValueIcon) => unlabeled().length > 0 || hasValueIcon && keys().length > 0,
    // The value with an item added, or removed when it's there, for `multiple`.
    toggled(key, itemValue) {
      if (!isSelected(key, itemValue)) {
        return [...values(), itemValue];
      }
      return values().filter((value) => toKey(value) !== key);
    },
    // The value without one item's key, for removing a chip.
    without: (key) => values().filter((value) => toKey(value) !== key),
    // What selecting nothing is: `null`, or an empty list with `multiple`.
    empty: () => store.get().multiple ? [] : null,
    // Sets the value a browser restored, from the keys it saved, through
    // `write`. Keys whose items haven't arrived hold their place until they
    // do, unless something sets the value first.
    restore(saved, write) {
      stopRestoring();
      let keys2 = [];
      try {
        const parsed2 = JSON.parse(saved);
        if (Array.isArray(parsed2)) {
          keys2 = parsed2;
        }
      } catch {
      }
      const { multiple } = store.get();
      if (!multiple) {
        keys2 = keys2.slice(0, 1);
      }
      const waiting = /* @__PURE__ */ new Map();
      const found2 = keys2.map((key, index) => {
        const value2 = listbox.valueOf(key);
        if (value2 === void 0) {
          waiting.set(index, key);
        }
        return value2 ?? key;
      });
      const value = multiple ? found2 : found2[0] ?? null;
      if (!waiting.size) {
        return write(value);
      }
      const request = { value, keys: waiting };
      restoring2 = request;
      write(value);
      if (restoring2 !== request) {
        return;
      }
      const held5 = store.get().value;
      if (!sameValue(held5, value)) {
        return stopRestoring();
      }
      restoring2 = { value: held5, keys: waiting };
      stopWaiting = store.subscribe(fillArrived);
    },
    stopRestoring,
    // Whether the value changing now is a restore's late items taking their slots.
    isFilling: () => filling
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/live.js
function live(read) {
  return {
    read,
    /**
     * Writes the attributes to `el` now and on every change the part hears.
     * Returns the cleanup, which removes them again.
     */
    attach(part, el) {
      const channel = `live:${part.id}`;
      const write = () => applyAttrs(el, liveAttrs(part), channel);
      write();
      const unsubscribe = subscribe(part, write);
      return () => {
        unsubscribe();
        applyAttrs(el, {}, channel);
      };
    }
  };
}
function direct(names4) {
  const written = /* @__PURE__ */ new WeakMap();
  return {
    names: names4,
    /** Keeps the attributes current on `el` on every change the part hears. Returns the cleanup. */
    attach: (part, el) => {
      let last = attrs(part);
      let own = written.get(el);
      if (own) {
        for (const [name, value] of own) {
          if (last[name] === void 0 && el.getAttribute(name) === value) {
            el.removeAttribute(name);
          }
        }
        own.clear();
      }
      const sync = (values) => {
        for (let index = 0; index < names4.length; index++) {
          const name = names4[index];
          const value = values[name];
          if (value === void 0) {
            if (last[name] !== void 0 && el.getAttribute(name) === last[name]) {
              el.removeAttribute(name);
            }
            continue;
          }
          const current = el.getAttribute(name);
          if (name === "aria-labelledby" && madeLabel(value)) {
            const label = el.getAttribute("aria-label");
            if (label?.trim() && label !== values["aria-label"]) {
              if (current !== null && current === last[name]) {
                el.removeAttribute(name);
              }
              continue;
            }
          }
          if (current === value) {
            continue;
          }
          if (authorOwned.has(name) && current !== null && current !== last[name]) {
            continue;
          }
          el.setAttribute(name, value);
          if (!own) {
            written.set(el, own = /* @__PURE__ */ new Map());
          }
          own.set(name, value);
        }
        last = values;
      };
      sync(last);
      return subscribe(part, () => sync(attrs(part)));
    }
  };
}
var applied = /* @__PURE__ */ new WeakMap();
var found = /* @__PURE__ */ new WeakMap();
var writing;
function applyAttrs(el, attrs2, channel = "render") {
  writeAttrs(el, attrs2, channel, false);
}
function releaseAttrs(el, channel, keep2 = []) {
  const written = applied.get(el)?.[channel];
  const kept = {};
  for (const name of keep2) {
    kept[name] = written?.get(name);
  }
  writeAttrs(el, kept, channel, true);
}
function markAuthored(el, name) {
  if (el === writing) {
    return;
  }
  for (const written of Object.values(applied.get(el) ?? {})) {
    written.delete(name);
  }
  for (const values of Object.values(found.get(el) ?? {})) {
    values.delete(name);
  }
}
function isAuthored(el, name) {
  const current = el.getAttribute(name);
  if (current === null) {
    return false;
  }
  for (const written of Object.values(applied.get(el) ?? {})) {
    if (written.get(name) === current) {
      return false;
    }
  }
  return true;
}
function writeAttrs(el, attrs2, channel, release4, firstWrite) {
  const outer = writing;
  writing = el;
  try {
    if (firstWrite && !applied.get(el)?.[channel]) {
      firstWrite(el, attrs2, channel, applied.get(el));
    }
    writeChannel(el, attrs2, channel, release4);
  } finally {
    writing = outer;
  }
}
function writeChannel(el, attrs2, channel, release4) {
  const channels2 = applied.get(el);
  if (!channels2 && !release4) {
    writeFirst(el, attrs2, channel);
    return;
  }
  writeAgain(el, attrs2, channel, release4, channels2);
}
function writeFirst(el, attrs2, channel) {
  const written = /* @__PURE__ */ new Map();
  if (attrs2.style !== void 0) {
    for (const [property, value] of styleDeclarations(attrs2.style)) {
      written.set(`style:${property}`, value);
      if (el.style.getPropertyValue(property) !== value) {
        el.style.setProperty(property, value);
      }
    }
  }
  const named2 = madeLabel(attrs2["aria-labelledby"]) && !!el.getAttribute("aria-label")?.trim();
  for (const [name, value] of Object.entries(attrs2)) {
    if (value === void 0 || name === "style") {
      continue;
    }
    const current = el.getAttribute(name);
    if (name === "id" && keepsId(current, {}, channel)) {
      continue;
    }
    if (name === "aria-labelledby" && named2) {
      if (madeLabel(current)) {
        keepFound(el, channel, name, current);
        el.removeAttribute(name);
      }
      continue;
    }
    if (current !== null && current !== value && authorOwned.has(name) && !(name === "aria-labelledby" && madeLabel(current))) {
      continue;
    }
    written.set(name, value);
    if (current !== null) {
      keepFound(el, channel, name, current);
    }
    if (current === value) {
      continue;
    }
    if (name === "value" && isTextField(el) && el.value !== value) {
      el.value = value;
    }
    el.setAttribute(name, value);
  }
  applied.set(el, { [channel]: written });
}
function writeAgain(el, attrs2, channel, release4, channels2) {
  const previous = channels2?.[channel];
  let hasDefined = false;
  let hasAuthorOwned = false;
  for (const name in attrs2) {
    if (attrs2[name] !== void 0) {
      hasDefined = true;
      if (authorOwned.has(name)) {
        hasAuthorOwned = true;
      }
    }
  }
  if (!previous && !hasDefined) {
    if (release4) {
      delete found.get(el)?.[channel];
    }
    return;
  }
  if (!channels2) {
    applied.set(el, channels2 = {});
  }
  const written = /* @__PURE__ */ new Map();
  const styles = attrs2.style === void 0 ? void 0 : styleDeclarations(attrs2.style);
  if (styles) {
    for (let index = 0; index < styles.length; index++) {
      written.set(`style:${styles[index][0]}`, styles[index][1]);
    }
  }
  for (const name in attrs2) {
    const value = attrs2[name];
    if (value !== void 0 && name !== "style") {
      written.set(name, value);
    }
  }
  const id = written.has("id") || previous?.has("id") ? el.getAttribute("id") : null;
  const keeps = keepsId(id, channels2, channel);
  if (keeps) {
    written.delete("id");
  }
  if (!hasAuthorOwned && previous) {
    for (const name of previous.keys()) {
      if (authorOwned.has(name)) {
        hasAuthorOwned = true;
        break;
      }
    }
  }
  let authors;
  let read;
  if (hasAuthorOwned) {
    authors = /* @__PURE__ */ new Set();
    read = /* @__PURE__ */ new Map();
    const checkAuthor = (name) => {
      if (!authorOwned.has(name) || read.has(name)) {
        return;
      }
      const current = el.getAttribute(name);
      read.set(name, current);
      if (current === null || current === written.get(name) || name === "aria-labelledby" && madeLabel(current)) {
        return;
      }
      for (const key in channels2) {
        if (channels2[key].get(name) === current) {
          return;
        }
      }
      authors.add(name);
    };
    for (const name of written.keys()) {
      checkAuthor(name);
    }
    if (previous) {
      for (const name of previous.keys()) {
        checkAuthor(name);
      }
    }
    for (const name of authors) {
      written.delete(name);
    }
  }
  const reference = written.get("aria-labelledby");
  if (reference !== void 0 && madeLabel(reference) && isAuthored(el, "aria-label") && !!el.getAttribute("aria-label")?.trim()) {
    written.delete("aria-labelledby");
  }
  if (previous) {
    for (const name of previous.keys()) {
      if (written.has(name) || authors?.has(name) || name === "id" && keeps) {
        continue;
      }
      if (name.startsWith("style:")) {
        el.style.removeProperty(name.slice(6));
        continue;
      }
      if (!release4) {
        el.removeAttribute(name);
        keepFound(el, channel, name, null);
        continue;
      }
      const current = el.getAttribute(name);
      if (current !== previous.get(name)) {
        continue;
      }
      const original = found.get(el)?.[channel]?.get(name);
      if (original === void 0) {
        el.removeAttribute(name);
      } else if (current !== original) {
        el.setAttribute(name, original);
      }
    }
  }
  if (styles) {
    for (let index = 0; index < styles.length; index++) {
      const [property, value] = styles[index];
      if (el.style.getPropertyValue(property) !== value) {
        el.style.setProperty(property, value);
      }
    }
  }
  for (const name in attrs2) {
    const value = attrs2[name];
    if (value === void 0 || !written.has(name)) {
      continue;
    }
    const current = name === "id" ? id : read?.has(name) ? read.get(name) : el.getAttribute(name);
    if (current !== (previous?.get(name) ?? null)) {
      keepFound(el, channel, name, current);
    }
    if (current === value) {
      continue;
    }
    if (name === "value" && isTextField(el) && el.value !== value) {
      el.value = value;
    }
    el.setAttribute(name, value);
  }
  if (written.size) {
    channels2[channel] = written;
  } else {
    delete channels2[channel];
  }
  if (release4) {
    const originals = found.get(el)?.[channel];
    for (const [name, value] of originals ?? []) {
      if (!previous?.has(name) && !el.hasAttribute(name)) {
        el.setAttribute(name, value);
      }
    }
    for (const name of originals ? [...originals.keys()] : []) {
      if (!written.has(name)) {
        originals.delete(name);
      }
    }
  }
}
function keepFound(el, channel, name, value) {
  const kept = value == null || name === "id" ? void 0 : references.includes(name) ? authoredIds(value) : value;
  if (kept === void 0) {
    return void found.get(el)?.[channel]?.delete(name);
  }
  let channels2 = found.get(el);
  if (!channels2) {
    found.set(el, channels2 = {});
  }
  ;
  (channels2[channel] ??= /* @__PURE__ */ new Map()).set(name, kept);
}
var authoredIds = (ids) => ids.split(/\s+/).filter((id) => id && !id.startsWith("ui-sdk-")).join(" ") || void 0;
function keepsId(id, channels2, channel) {
  if (id === null || id === channels2[channel]?.get("id")) {
    return false;
  }
  if (!id.startsWith("ui-sdk-")) {
    return true;
  }
  for (const key in channels2) {
    if (channels2[key].get("id") === id) {
      return true;
    }
  }
  return false;
}
var isTextField = (el) => el.localName === "textarea" || el.localName === "input" && el.type !== "file";
function styleDeclarations(css2) {
  const declarations = [];
  for (const declaration of css2.split(";")) {
    const index = declaration.indexOf(":");
    if (index > 0) {
      declarations.push([
        declaration.slice(0, index).trim(),
        declaration.slice(index + 1).trim()
      ]);
    }
  }
  return declarations;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-select-all.js
var groupOf = (key) => key === SELECT_ALL ? void 0 : key.slice(SELECT_ALL.length + 1);
function coverage({ listbox, selection, limit }, key) {
  const keys = listbox.selectable(groupOf(key));
  let selected = 0;
  for (const item of keys) {
    if (selection.isSelected(item)) {
      selected++;
    }
  }
  const max = limit?.();
  const fits = max === void 0 || selection.keys().length + keys.length - selected <= max;
  return { keys, selected, fits };
}
function selectAllState(api, key, highlighted) {
  const { keys, selected, fits } = coverage(api.internal, key);
  const checked = keys.length > 0 && selected === keys.length;
  return {
    checked,
    indeterminate: selected > 0 && !checked,
    highlighted: highlighted === key,
    disabled: !keys.length || !checked && !fits
  };
}
function toggledAll(api, key) {
  const { listbox, selection } = api.internal;
  const { keys, selected, fits } = coverage(api.internal, key);
  if (!keys.length) {
    return void 0;
  }
  if (selected === keys.length) {
    const removed = new Set(keys);
    return selection.values().filter((value) => !removed.has(selection.keysOf([value])[0]));
  }
  if (!fits) {
    return void 0;
  }
  const added = keys.filter((item) => !selection.isSelected(item));
  for (const item of added) {
    const entry = listbox.find(item);
    if (entry) {
      listbox.remember(item, entry.label, entry.value);
    }
  }
  return [...selection.values(), ...added.map((item) => listbox.valueOf(item))];
}
function selectAllFeature({ focus }) {
  return {
    slots: { "select-all": selectAllPart({ focus }) },
    extend(api) {
      api.internal.hooks.choose = (key, event) => {
        const value = toggledAll(api, key);
        if (value) {
          api.internal.changeValue(value, { reason: "item-press", event });
        }
      };
    }
  };
}
function selectAllPart({ focus }) {
  return {
    present: (state) => state.multiple,
    state: (state, { api, key }) => selectAllState(api, key, state.highlighted),
    role: "option",
    focus,
    attrs: (state, { id, api, key }) => {
      const { checked, indeterminate, disabled } = selectAllState(
        api,
        key,
        state.highlighted
      );
      return {
        id: optionId(id, key),
        tabindex: focus === "roving" || state.focusInList ? "-1" : void 0,
        "aria-selected": String(checked),
        "aria-checked": checked ? "true" : indeterminate ? "mixed" : "false",
        "aria-disabled": disabled ? "true" : void 0,
        "data-disabled": disabled ? "" : void 0,
        ...checkedAttrs(indeterminate ? "indeterminate" : checked)
      };
    },
    live: live((state, { key }) => ({
      "data-highlighted": state.highlighted === key ? "" : void 0
    })),
    on: {
      ...pressKeepsFocus,
      pointermove: (event, { api, key }) => api.internal.hover(key, event)
    },
    press: ({ api, key }, event) => api.internal.choose(key, event),
    bind: (el, { api, key }) => api.internal.listbox.register(key, el, () => ({
      value: key,
      label: textOf(el),
      pinned: true
    }))
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/action.js
var DEFAULT_PENDING_ANNOUNCEMENT = "Loading";
var PENDING_ANNOUNCE_DELAY = 1e3;
var popupResults = /* @__PURE__ */ new WeakSet();
var popupResult = (promise) => (popupResults.add(promise), promise);
var isPromise = (value) => !!value && typeof value.then === "function" && !popupResults.has(value);
var canceledAction = /* @__PURE__ */ Symbol("canceled action");
function runAction(action, source, handlers2) {
  const failed = (error) => {
    if (dev) {
      note(
        "an action failed. The error is in its part's `error` state.",
        void 0,
        error
      );
    }
    handlers2.failed(error);
  };
  const done = () => withSource(source, handlers2.done);
  let result;
  try {
    result = action({ source });
  } catch (error) {
    return failed(error);
  }
  if (result === canceledAction) {
    return;
  }
  if (!isPromise(result)) {
    return done();
  }
  handlers2.pending(true);
  result.then(
    () => {
      handlers2.pending(false);
      done();
    },
    (error) => {
      handlers2.pending(false);
      failed(error);
    }
  );
}
function announcePending(context2, isPending) {
  const say = () => {
    const text = context2.options().pendingAnnouncement ?? DEFAULT_PENDING_ANNOUNCEMENT;
    Promise.resolve().then(() => (init_announce(), announce_exports)).then(
      ({ announce: announce2 }) => wasPending && announce2(text),
      () => {
      }
    );
  };
  let timer;
  let wasPending = false;
  const unsubscribe = context2.store.subscribe(() => {
    const pending2 = isPending();
    if (pending2 === wasPending) {
      return;
    }
    wasPending = pending2;
    clearTimeout(timer);
    if (pending2) {
      timer = setTimeout(say, PENDING_ANNOUNCE_DELAY);
    }
  });
  context2.onDestroy(() => {
    wasPending = false;
    clearTimeout(timer);
    unsubscribe();
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/elements.js
function elements(context2, slot) {
  const bound = [...context2.parts()].filter(
    (part) => part.slot === slot && !!part.el?.isConnected
  );
  return inDocumentOrder(bound).map(({ el, key, props }) => ({
    el,
    key,
    props
  }));
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox-parts.js
init_env();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox-chips.js
function chipsThatFit({
  available: available2,
  gap,
  widths,
  overflow: overflow2,
  reserve
}) {
  const fit = (count2, used2, extra) => (count2 ? used2 + gap : 0) + extra + reserve <= available2;
  const unknown = widths.indexOf(void 0);
  const measured2 = unknown === -1 ? widths.length : unknown;
  let used = 0;
  let fits = 0;
  for (let index = 0; index < measured2; index++) {
    used += (index ? gap : 0) + widths[index];
    if (fits === index && fit(index + 1, used, overflow2 + gap)) {
      fits = index + 1;
    }
  }
  if (unknown === -1) {
    return fit(widths.length, used, 0) ? widths.length : fits;
  }
  return fits === measured2 ? measured2 + 1 : fits;
}
function bindChipsOverflow(container, {
  chips,
  overflow: overflow2,
  input: input2,
  report: report2,
  subscribe: subscribe2
}) {
  if (typeof ResizeObserver === "undefined") {
    return () => {
    };
  }
  const widths = /* @__PURE__ */ new WeakMap();
  const observed = /* @__PURE__ */ new Set();
  let available2 = 0;
  let frame = 0;
  const schedule = () => {
    if (!frame) {
      frame = requestAnimationFrame(decide);
    }
  };
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const box = entry.borderBoxSize?.[0];
      if (entry.target === container) {
        available2 = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
        continue;
      }
      const width = box?.inlineSize ?? entry.contentRect.width;
      if (width > 0) {
        widths.set(entry.target, width);
      }
    }
    schedule();
  });
  function observe() {
    const current = /* @__PURE__ */ new Set([container, overflow2, ...chips()]);
    for (const el of current) {
      if (!observed.has(el)) {
        observer.observe(el, { box: "border-box" });
      }
    }
    for (const el of observed) {
      if (!current.has(el)) {
        observer.unobserve(el);
      }
    }
    observed.clear();
    for (const el of current) {
      observed.add(el);
    }
  }
  function decide() {
    frame = 0;
    const list = chips();
    const style = getComputedStyle(container);
    const field = input2();
    const visible = chipsThatFit({
      available: available2,
      gap: parseFloat(style.columnGap) || 0,
      widths: list.map((el) => widths.get(el)),
      overflow: widths.get(overflow2) ?? 0,
      reserve: field ? parseFloat(getComputedStyle(field).minWidth) || 0 : 0
    });
    report2(visible >= list.length ? null : visible);
  }
  observe();
  let seen = chips();
  const unsubscribe = subscribe2(() => {
    const next2 = chips();
    if (next2.length === seen.length && next2.every((el, index) => el === seen[index])) {
      return;
    }
    seen = next2;
    observe();
    schedule();
  });
  return () => {
    unsubscribe();
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox-keyboard.js
init_env();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/option-names.js
var capitalized = (key) => `${key[0].toUpperCase()}${key.slice(1)}`;
var callbackName = (key, kind) => `on${capitalized(key)}${kind}`;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/change.js
function debug(context2, key, value, reason, source) {
  if (dev && context2.options().debug) {
    console.debug(
      `[ui-sdk] ${context2.label}#${context2.id} ${key}: ${String(value)} (${reason}, ${source})`
    );
  }
}
function changeFrom(context2, source) {
  const { store, options } = context2;
  const requested = /* @__PURE__ */ new Map();
  const asked = /* @__PURE__ */ new Map();
  const changing = /* @__PURE__ */ new Map();
  context2.onOptions((next2, synced) => {
    if (dev) {
      heardControlled(requested, next2);
    }
    if (!synced) {
      return;
    }
    let source2;
    for (const [key, entry] of requested) {
      if (!(key in synced)) {
        continue;
      }
      if (sameValue(synced[key], entry.value)) {
        source2 = entry.source;
      }
      requested.delete(key);
    }
    return source2;
  });
  if (dev) {
    context2.onDestroy(() => forgetControlled(requested));
  }
  return (key, value, details) => {
    if (changing.has(key) && sameValue(changing.get(key), value)) {
      return false;
    }
    const ask = (asked.get(key) ?? 0) + 1;
    asked.set(key, ask);
    const previous = store.get()[key];
    if (sameValue(previous, value)) {
      return false;
    }
    const { reason, event } = details;
    const callbackDetails = createDetails(
      details,
      details.source ?? source(reason, event)
    );
    if (dev) {
      checkEvent(reason, event, { component: context2.label, id: context2.id });
    }
    debug(context2, key, value, reason, callbackDetails.source);
    const current = options();
    const isControlled = current[key] !== void 0;
    const outer = changing.has(key);
    const outerValue = changing.get(key);
    changing.set(key, value);
    try {
      withSource(callbackDetails.source, () => {
        const name = callbackName(key, "Change");
        const callback = current[name];
        if (typeof callback === "function") {
          const prevented = dev && !!event?.defaultPrevented;
          callback(value, callbackDetails);
          if (dev) {
            checkPrevented(name, prevented, callbackDetails, {
              component: context2.label,
              id: context2.id
            });
          }
        }
        const askedInside = asked.get(key) !== ask;
        if (!callbackDetails.canceled && !isControlled && !askedInside) {
          store.set({ [key]: value });
        }
      });
    } finally {
      if (outer) {
        changing.set(key, outerValue);
      } else {
        changing.delete(key);
      }
    }
    if (dev) {
      emit({
        type: "change",
        component: context2.label,
        id: context2.id,
        key,
        value,
        reason,
        source: callbackDetails.source,
        canceled: callbackDetails.canceled,
        controlled: isControlled
      });
    }
    if (callbackDetails.canceled) {
      watchers.cancel?.(context2.id, key, callbackDetails.source);
      return false;
    }
    watchers.change?.(context2.id, key, value, callbackDetails, previous);
    if (isControlled) {
      requested.set(key, { value, source: callbackDetails.source });
      if (dev) {
        expectControlled(
          requested,
          {
            component: context2.label,
            id: context2.id,
            key,
            value,
            reason,
            source: callbackDetails.source
          },
          () => options()[key]
        );
      }
    }
    return true;
  };
}
function log(context2, key, value, details) {
  const source = details.source ?? resolveSource(details.reason);
  if (dev) {
    emit({
      type: "change",
      component: context2.label,
      id: context2.id,
      key,
      value,
      reason: details.reason,
      source,
      canceled: false,
      controlled: false
    });
  }
  debug(context2, key, value, details.reason, source);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/input-source.js
var changeSource = (reason, event) => resolveSource(reason, event && (() => sourceOf(event)));
function inputSource() {
  trackInput();
  return changeSource;
}
function createChange(context2, source = inputSource()) {
  return changeFrom(context2, source);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/early-text.js
var early2;
function takeEarlyText(input2) {
  const text = early2?.get(input2);
  early2?.delete(input2);
  return text;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/forms/form.js
init_style();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/forms/value.js
init_events();
var watchers2 = /* @__PURE__ */ new WeakMap();
function prototypeValue(el) {
  return Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
}
function pageDocument(el) {
  const doc = el.ownerDocument;
  return doc.defaultView ? doc : globalThis.document ?? doc;
}
function afterReset(event, run) {
  setTimeout(() => {
    if (!event.defaultPrevented) {
      run();
    }
  });
}
function watchDocumentReset(input2, run) {
  return onDocument(
    pageDocument(input2),
    "reset",
    (event) => {
      if (event.target === input2.form) {
        afterReset(event, run);
      }
    },
    true
  );
}
var scriptWrites = /* @__PURE__ */ new Set();
function writeFromScript(el, write) {
  if (scriptWrites.has(el)) {
    return write();
  }
  scriptWrites.add(el);
  try {
    write();
  } finally {
    scriptWrites.delete(el);
  }
}
function writingFromScript(el) {
  for (let node = el; node; node = node.parentElement) {
    if (scriptWrites.has(node)) {
      return true;
    }
  }
  return false;
}
function writeValue(el, value, options) {
  if (options?.asUser && !writingFromScript(el)) {
    prototypeValue(el).set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  } else if (el.value !== value) {
    el.value = value;
  }
}
function notify(el, source) {
  watchers2.get(el)?.forEach((listener) => listener(source));
}
function watchValue(el, listener) {
  let listeners = watchers2.get(el);
  if (!listeners) {
    listeners = /* @__PURE__ */ new Set();
    watchers2.set(el, listeners);
    intercept(el);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) {
      return;
    }
    watchers2.delete(el);
    release3(el);
  };
}
var restores = /* @__PURE__ */ new WeakMap();
var wrapped = /* @__PURE__ */ new WeakMap();
function intercept(el) {
  let layer = wrapped.get(el);
  if (!layer || !Object.getOwnPropertyDescriptor(el, "value")) {
    const own = Object.getOwnPropertyDescriptor(el, "value");
    const base = own ?? prototypeValue(el);
    const wrapper2 = {
      configurable: true,
      enumerable: base.enumerable,
      get() {
        return base.get.call(el);
      },
      set(value) {
        base.set.call(el, value);
        notify(el, "write");
      }
    };
    Object.defineProperty(el, "value", wrapper2);
    layer = {
      wrapper: wrapper2,
      unwrap: () => {
        if (own) {
          Object.defineProperty(el, "value", own);
        } else {
          delete el.value;
        }
      }
    };
    wrapped.set(el, layer);
  }
  const { wrapper, unwrap } = layer;
  const onInput = () => notify(el, "input");
  el.addEventListener("input", onInput);
  const unwatchReset = watchDocumentReset(el, () => notify(el, "reset"));
  restores.set(el, () => {
    el.removeEventListener("input", onInput);
    unwatchReset();
    if (Object.getOwnPropertyDescriptor(el, "value")?.set === wrapper.set) {
      unwrap();
      wrapped.delete(el);
    }
  });
}
function release3(el) {
  restores.get(el)?.();
  restores.delete(el);
}
function keepsValueOnReset(value, defaultValue) {
  return value !== void 0 && defaultValue === void 0;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/forms/form.js
var internalsOf = /* @__PURE__ */ new WeakMap();
var focusOf = /* @__PURE__ */ new WeakMap();
function focusWith(el, focus) {
  focusOf.set(el, focus);
  return () => {
    if (focusOf.get(el) === focus) {
      focusOf.delete(el);
    }
  };
}
function focusControl(el) {
  const focus = focusOf.get(el);
  if (focus) {
    focus();
  } else {
    el.focus();
  }
}
var focusing = /* @__PURE__ */ new WeakSet();
function claimInvalidFocus(el, form) {
  const owner2 = form ?? el.ownerDocument;
  if (focusing.has(owner2)) {
    return;
  }
  focusing.add(owner2);
  setTimeout(() => focusing.delete(owner2));
  focusControl(el);
}
function attachFormInternals(el, internals, bind2) {
  internalsOf.set(el, { internals, bind: bind2 });
}
function formInternals(el) {
  return el ? internalsOf.get(el)?.internals : void 0;
}
var messages = /* @__PURE__ */ new Map();
function valueMissingMessage(type) {
  if (typeof document === "undefined") {
    return "";
  }
  if (!messages.has(type)) {
    const control = type === "select" ? document.createElement("select") : Object.assign(document.createElement("input"), { type });
    control.name = "message";
    control.required = true;
    messages.set(type, control.validationMessage);
  }
  return messages.get(type);
}
var validityListeners = /* @__PURE__ */ new Set();
function validityChanged(el) {
  validityListeners.forEach((listener) => listener(el));
}
function dispatchChange(el, types = ["input", "change"]) {
  if (!el || writingFromScript(el)) {
    return;
  }
  queueMicrotask(() => {
    if (!el.isConnected) {
      return;
    }
    if (types.includes("input")) {
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    }
    if (types.includes("change")) {
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
}
function fieldsetDisabled(el) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (!(node instanceof HTMLFieldSetElement) || !node.disabled) {
      continue;
    }
    const legend = node.querySelector(":scope > legend");
    if (!legend?.contains(el)) {
      return true;
    }
  }
  return false;
}
var hiddenInputStyle = `${visuallyHiddenStyle};opacity:0;pointer-events:none`;
var hiddenInputRule = `@layer ui-sdk{:where(:is(input,textarea)[data-slot][aria-hidden="true"][tabindex="-1"]){${hiddenInputStyle}}}`;
function associate(input2, options) {
  const unwatchReset = watchDocumentReset(input2, () => {
    options.reset();
    options.write();
  });
  const onFocus = () => options.focus();
  input2.addEventListener("focus", onFocus);
  const written = () => `${input2.checked} ${input2.value}`;
  let unpinned;
  const onInvalid = () => {
    if (unpinned) {
      return;
    }
    const held5 = written();
    input2.style.inset = "auto";
    unpinned = options.subscribe(() => {
      if (written() !== held5 || input2.validity.valid) {
        unpinned?.();
        unpinned = void 0;
        input2.style.inset = "0";
      }
    });
  };
  input2.addEventListener("invalid", onInvalid);
  const unwatchFieldsets = watchFieldsets(input2, options.disabled);
  return () => {
    unwatchReset();
    unpinned?.();
    input2.removeEventListener("focus", onFocus);
    input2.removeEventListener("invalid", onInvalid);
    unwatchFieldsets();
  };
}
var moves = /* @__PURE__ */ new WeakMap();
function watchFieldsets(el, onChange) {
  let disabled;
  let observer;
  let active2 = true;
  const check = () => {
    let lastFieldset = null;
    let now = false;
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (node instanceof HTMLFieldSetElement) {
        lastFieldset = node;
        if (!now && node.disabled) {
          const legend = node.querySelector(":scope > legend");
          if (!legend?.contains(el)) {
            now = true;
          }
        }
      }
    }
    if (lastFieldset && typeof MutationObserver !== "undefined") {
      observer ??= new MutationObserver(check);
      observer.disconnect();
      for (let node = el.parentElement; node; node = node.parentElement) {
        observer.observe(node, {
          childList: true,
          attributeFilter: ["disabled"]
        });
        if (node === lastFieldset) {
          break;
        }
      }
    } else {
      observer?.disconnect();
    }
    if (now !== disabled) {
      onChange(disabled = now);
    }
  };
  const watch = () => {
    if (!active2) {
      return;
    }
    check();
    moves.set(el, check);
  };
  if (el.isConnected) {
    watch();
  } else {
    queueMicrotask(watch);
  }
  return () => {
    active2 = false;
    observer?.disconnect();
    moves.delete(el);
  };
}
var elementMoved = (el) => moves.get(el)?.();
var isDisabled = (state) => state.disabled || state.formDisabled;
function bindValueInput(input2, options) {
  const write = () => writeValue(input2, options.value());
  write();
  const onChange = (event) => {
    if (!trusted(event) || input2.value === options.value()) {
      return;
    }
    options.autofill?.(input2.value);
    write();
  };
  input2.addEventListener("change", onChange);
  const cleanups = [
    options.subscribe(write),
    associate(input2, { ...options, write }),
    () => input2.removeEventListener("change", onChange)
  ];
  return () => cleanups.forEach((cleanup) => cleanup());
}
function bindInternals(el, options) {
  const attached = internalsOf.get(el);
  return attached ? attached.bind(el, attached.internals, options) : () => {
  };
}
var labelCount = globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.label-ids@1")] ??= { count: 0 };
function nameFromLabels(el, target = el) {
  return formInternals(el) ? labelledBy(target, () => labelsOf(el), el) : () => {
  };
}
function labelsOf(el) {
  const labels = [];
  const around = el.closest("label");
  if (around?.control === el) {
    labels.push(around);
  }
  if (el.id) {
    const root = el.getRootNode();
    root.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((label) => {
      if (label !== around && label.control === el) {
        labels.push(label);
      }
    });
  }
  return labels.sort(documentOrder);
}
function labelledBy(el, findLabels, watch = el) {
  let written;
  const update = () => {
    const current = el.getAttribute("aria-labelledby");
    if (current !== null && current !== written) {
      return;
    }
    if (el.hasAttribute("aria-label")) {
      if (written !== void 0) {
        el.removeAttribute("aria-labelledby");
      }
      written = void 0;
      return;
    }
    const labels = findLabels();
    for (const label of labels) {
      if (!label.id) {
        label.id = `ui-sdk-native-label-${++labelCount.count}`;
      }
    }
    const ids = labels.map((label) => label.id).join(" ");
    if (!ids) {
      if (written !== void 0) {
        el.removeAttribute("aria-labelledby");
      }
      written = void 0;
      return;
    }
    written = ids;
    if (current !== ids) {
      el.setAttribute("aria-labelledby", ids);
    }
  };
  queueMicrotask(update);
  watch.addEventListener("focusin", update);
  return () => watch.removeEventListener("focusin", update);
}
function takeTypedText(input2, shown, take) {
  const typed = () => input2.value !== input2.defaultValue && !shown().includes(input2.value);
  const text = takeEarlyText(input2);
  if (typed()) {
    take();
    return;
  }
  if (text === void 0) {
    return;
  }
  queueMicrotask(() => {
    if (input2.isConnected && !typed()) {
      input2.value = text;
      if (typed()) {
        take();
      }
    }
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-listing.js
var noListing = {};
function keepListing(store, listbox, selection) {
  let last;
  deriveState(
    { store },
    ["listing"],
    (state) => {
      const inputs = [
        ...listbox.listingInputs(),
        ...selection?.inputs() ?? []
      ];
      if (!last || !sameValue(inputs, last.inputs)) {
        const next2 = listbox.listing(
          selection?.entry,
          selection?.selectedKeys?.(),
          state.listing
        );
        last = {
          inputs,
          listing: sameEntries(state.listing, next2) ? state.listing : next2
        };
      }
      return { listing: last.listing };
    },
    { live: false }
  );
}
function sameEntries(a, b) {
  for (const key in a) {
    if (a[key] !== b[key]) {
      return false;
    }
  }
  for (const key in b) {
    if (typeof a[key] !== "string") {
      return false;
    }
  }
  return true;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/bound-keys.js
var queued2 = /* @__PURE__ */ new WeakMap();
function later(store, edit) {
  const waiting = queued2.get(store);
  if (waiting) {
    return void waiting.push(edit);
  }
  const edits = [edit];
  queued2.set(store, edits);
  afterBind(() => {
    queued2.delete(store);
    const draft = {};
    for (const run of edits) {
      run(draft);
    }
    store.set(draft);
  });
}
function keyWhileBound(store, field, key) {
  const edit = (change) => later(store, (draft) => {
    draft[field] = change(
      draft[field] ?? store.get()[field]
    );
  });
  let bound = true;
  let added = false;
  edit((keys) => {
    if (!bound) {
      return keys;
    }
    added = true;
    return [...keys, key];
  });
  return () => {
    bound = false;
    edit((keys) => {
      if (!added) {
        return keys;
      }
      const index = keys.indexOf(key);
      return index === -1 ? keys : keys.filter((_, at) => at !== index);
    });
  };
}
function flagWhileBound(store, key, { now = false } = {}) {
  const flag = (value) => now ? store.set({ [key]: value }) : later(store, (draft) => draft[key] = value);
  flag(true);
  return () => flag(false);
}
function settleFlag(store, key) {
  later(store, (draft) => {
    if (draft[key] === void 0 && store.get()[key] === null) {
      draft[key] = false;
    }
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-parts.js
init_env();
var noItems2 = [];
var listStepKeys = [
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  "ctrl+n",
  "ctrl+p"
];
var isLocked = (state) => isDisabled(state) || state.readOnly;
var formAttrs = (state) => ({
  "data-disabled": isDisabled(state) ? "" : void 0,
  "data-readonly": state.readOnly ? "" : void 0,
  "data-required": state.required ? "" : void 0
});
function stashContent(el, shown, subscribe2) {
  const stash = el.ownerDocument.createDocumentFragment();
  const write = () => {
    if (shown() && stash.childNodes.length) {
      el.append(stash);
    } else if (!shown() && el.childNodes.length) {
      stash.append(...Array.from(el.childNodes));
    }
  };
  write();
  const unsubscribe = subscribe2(write);
  return () => {
    unsubscribe();
    if (stash.childNodes.length) {
      el.append(stash);
    }
  };
}
function warnIfUnnamed(el, message, from, named2 = () => false) {
  if (!isBrowser) {
    return;
  }
  setTimeout(() => {
    if (!el.isConnected || named2() || el.getAttribute("aria-labelledby") || el.getAttribute("aria-label") || labelsOf(el).length) {
      return;
    }
    warn(message, from);
  }, 300);
}
function positionAttrs(index, listbox) {
  if (index === void 0) {
    return {};
  }
  return {
    "aria-posinset": String(index + 1),
    "aria-setsize": String(listbox.entries().length)
  };
}
function registerItem(el, {
  api,
  key,
  props
}) {
  return api.internal.listbox.register(key, el, () => {
    const latest = api.internal.itemProps(key) ?? props;
    return {
      value: latest.value,
      label: latest.label,
      keywords: latest.keywords,
      disabled: latest.disabled,
      group: latest.group,
      index: latest.index
    };
  });
}
function bindItem(el, { api, key, props }) {
  const unregister = registerItem(el, { api, key, props });
  if (api.internal.selection.isSelected(key, props.value)) {
    api.internal.selection.queueLabels();
  }
  return unregister;
}
function optionGroupPart() {
  return {
    // Its id is made for it, and names the group its items and label are in.
    props: { id: "id" },
    role: "group",
    attrs: (state, { id, key, api }) => ({
      "aria-labelledby": groupLabelledBy(state, id, key),
      hidden: api.internal.listbox.groupMatches(key) ? void 0 : ""
    })
  };
}
var groupLabelledBy = (state, id, group) => state.groupLabels.includes(group) ? `${id}-group-${idPart(group)}` : void 0;
function optionSeparatorPart() {
  return {
    role: "none",
    attrs: (state, { api }) => ({
      "aria-hidden": "true",
      hidden: api.internal.filterQuery() && !state.items ? "" : void 0
    })
  };
}
function emptyPart() {
  const isEmpty = (state, api) => api.internal.isEmpty(state);
  return {
    // Internal: passed by renderers.
    props: { stash: "boolean" },
    state: (state, { api }) => ({
      loading: state.status === "loading",
      empty: isEmpty(state, api),
      query: state.query
    }),
    role: "status",
    attrs: (state, { api }) => ({
      "aria-live": "polite",
      "aria-atomic": "true",
      "data-empty": isEmpty(state, api) ? "" : void 0,
      "data-loading": state.status === "loading" ? "" : void 0
    }),
    bind(el, { api, store, props }) {
      if (props.stash) {
        return stashContent(
          el,
          () => isEmpty(store.get(), api),
          store.subscribe
        );
      }
    }
  };
}
function statusPart() {
  return {
    state: (state, { api }) => ({
      status: state.status,
      loading: state.status === "loading",
      count: api.internal.itemCount()
    }),
    role: "status",
    attrs: (state) => ({
      "aria-live": "polite",
      "aria-atomic": "true",
      "data-loading": state.status === "loading" ? "" : void 0
    })
  };
}
function rootPart({
  focusOnSelfClick
}) {
  return {
    attrs: (state) => ({ ...formAttrs(state), ...openAttrs(state.open) }),
    bind: (el, context2) => bindFormRoot(el, context2, { focusOnSelfClick })
  };
}
function bindFormRoot(el, { api, store }, { focusOnSelfClick }) {
  const { selection } = api.internal;
  const unbind = bindInternals(el, {
    value: () => {
      const keys = selection.keys();
      return store.get().multiple ? keys : keys[0] ?? null;
    },
    name: () => store.get().name,
    state: () => JSON.stringify(selection.keys()),
    restore: api.internal.restore,
    valueMissing: () => store.get().required && selection.keys().length === 0,
    message: () => valueMissingMessage("select"),
    anchor: api.internal.controlElement,
    focus: api.focus,
    reset: api.internal.reset,
    disabled: api.internal.setFormDisabled,
    subscribe: store.subscribe
  });
  let unname = () => {
  };
  queueMicrotask(() => {
    const control = api.internal.controlElement();
    if (control) {
      unname = nameFromLabels(el, control);
    }
  });
  const onClick = (event) => {
    if (event.target === el) {
      api.focus();
    }
  };
  if (focusOnSelfClick) {
    el.addEventListener("click", onClick);
  }
  return () => {
    unbind();
    unname();
    el.removeEventListener("click", onClick);
  };
}
function hiddenInputPart(slot) {
  return {
    attrs: (state, { id, api }) => {
      const keys = api.internal.selection.keysOf(state.value);
      return {
        id: `${id}-${slot}`,
        name: state.multiple ? void 0 : state.name,
        value: state.multiple ? keys.join(",") : keys[0] ?? "",
        form: state.form,
        autocomplete: state.autoComplete,
        required: state.required ? "" : void 0,
        disabled: state.disabled ? "" : void 0,
        "aria-hidden": "true",
        tabindex: "-1",
        style: hiddenInputStyle
      };
    },
    bind: (el, { api, store }) => bindValueInput(el, {
      value: () => {
        const keys = api.internal.selection.keys();
        return store.get().multiple ? keys.join(",") : keys[0] ?? "";
      },
      subscribe: store.subscribe,
      focus: api.focus,
      autofill: api.internal.autofill,
      reset: api.internal.reset,
      disabled: api.internal.setFormDisabled
    })
  };
}
function valueInputPart() {
  return {
    props: { value: "string" },
    attrs: (state, { props }) => ({
      type: "hidden",
      name: state.name,
      value: props.value,
      form: state.form,
      disabled: isDisabled(state) ? "" : void 0
    })
  };
}
function itemIndicatorPart() {
  return {
    // Its id is made for it, and its item is the one it's inside, which every
    // renderer fills in, so `item` is set by the time it's read.
    props: {
      item: { kind: "string", from: "item.value", required: true },
      keepMounted: "boolean",
      id: "id"
    },
    present: (state, { props, api }) => !!props.keepMounted || api.internal.selection.isSelected(props.item),
    state: (state, { props, api }) => ({
      selected: api.internal.selection.isSelected(props.item)
    }),
    attrs: (state, { props, api }) => ({
      "aria-hidden": "true",
      "data-selected": api.internal.selection.isSelected(props.item) ? "" : void 0
    }),
    bind: (el, { api, props }) => api.internal.selection.isSelected(props.item) ? animateEntering(el) : void 0
  };
}
function groupLabelPart() {
  return {
    // Its group is the one it's inside, which every renderer fills in. The
    // group's id keys it too, so labels of two groups are two parts.
    props: {
      id: { kind: "string", from: "group.id", required: true },
      group: { kind: "string", from: "group.id", required: true }
    },
    attrs: (state, { id, props }) => ({
      id: `${id}-group-${idPart(props.group)}`
    }),
    bind: (el, { store, props }) => keyWhileBound(store, "groupLabels", props.group)
  };
}
function arrowPart() {
  return {
    // A sheet isn't placed against the trigger, so there's nothing to point at.
    present: (state) => state.presentation !== "sheet",
    state: (state) => ({ open: state.open }),
    attrs: (state) => ({ "aria-hidden": "true", ...openAttrs(state.open) }),
    // An arrow that binds after its list was placed points at the trigger at once.
    bind(_, { api }) {
      api.internal.popup.checkPlacement();
    }
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-control.js
function initialListControlState(options, query = options.query ?? options.defaultQuery ?? "") {
  const empty = () => options.multiple ? [] : null;
  const value = options.value !== void 0 ? options.value : options.defaultValue ?? empty();
  return {
    open: options.defaultOpen ?? false,
    mounted: options.open ?? options.defaultOpen ?? false,
    payload: void 0,
    titled: false,
    described: false,
    modal: false,
    value,
    initial: options.defaultValue ?? empty(),
    highlighted: null,
    trigger: null,
    prepared: false,
    listed: false,
    multiple: !!options.multiple,
    disabled: !!options.disabled,
    readOnly: !!options.readOnly,
    required: !!options.required,
    name: options.name,
    form: options.form,
    formDisabled: false,
    items: options.items,
    labels: 0,
    icons: 0,
    pageLocale: null,
    query,
    composingFrom: null,
    focusInList: false,
    status: options.status ?? "idle",
    mounts: 0,
    settled: false,
    presentation: "popover",
    groupLabels: [],
    listing: noListing
  };
}
function syncListControlState(options) {
  return {
    multiple: !!options.multiple,
    disabled: !!options.disabled,
    readOnly: !!options.readOnly,
    required: !!options.required,
    name: options.name,
    form: options.form,
    items: options.items,
    status: options.status ?? "idle",
    // Like a native control's default, changing it changes what a reset returns to.
    ...options.defaultValue === void 0 ? {} : { initial: options.defaultValue },
    ...options.open === void 0 ? {} : { open: options.open },
    ...options.value === void 0 ? {} : { value: options.value },
    ...options.query === void 0 ? {} : { query: options.query }
  };
}
function createListControl(context2, config) {
  const { id, store, options, element: element2 } = context2;
  const change = createChange(context2);
  const toKey = (value) => itemKey(value, options().itemToValue);
  const loadMore = createLoadMore({
    count: () => listbox.count(),
    query: config.query,
    status: () => store.get().status,
    onLoadMore: () => options().onLoadMore
  });
  let mountsQueued = false;
  const listbox = createFilteredListbox({
    store,
    onDestroy: context2.onDestroy,
    focus: config.focus,
    items: () => store.get().items,
    emptyItems: () => options().emptyItems,
    showEmpty: config.showEmpty,
    toKey,
    filter: config.filter,
    rank: () => typeof options().filter === "function",
    query: config.query,
    loop: () => options().loop ?? true,
    skipDisabled: true,
    active: () => store.get().open,
    blocked: config.blocked ? (entry) => config.blocked(entry, selection) : void 0,
    onHighlight: (key, index, event) => options().onHighlight?.(
      key === null || isSelectAll(key) || config.skip?.(key) ? null : listbox.valueOf(key) ?? null,
      { index, event }
    ),
    onLastReached: loadMore.reached,
    container: config.container ?? (() => element2("list") ?? config.contentElement()),
    scrollRoot: config.contentElement,
    // Parts that depend on the list, like the empty message and groups, update once per batch of items mounting.
    onRegister() {
      if (mountsQueued) {
        return;
      }
      mountsQueued = true;
      afterBind(() => {
        mountsQueued = false;
        store.set({ mounts: store.get().mounts + 1 });
      });
    }
  });
  const selection = createValueSelection({
    store,
    options,
    listbox,
    toKey,
    onDestroy: context2.onDestroy
  });
  const formElement = () => {
    const root = element2("root");
    if (formInternals(root)) {
      return root;
    }
    return element2("form-input");
  };
  function setValue(value, {
    reason = "imperative",
    event
  } = {}) {
    const state = store.get();
    if (reason !== "reset" && (isDisabled(state) || state.readOnly)) {
      return false;
    }
    selection.stopRestoring();
    const done = change("value", value, {
      reason,
      event
    });
    if (done && reason !== "reset" && reason !== "restore") {
      dispatchChange(formElement());
    }
    return done;
  }
  const hasValueIcon = () => context2.props("value-icon") !== void 0;
  const needsList = () => store.get().items || options().itemToLabel ? hasValueIcon() && selection.keys().length > 0 : selection.needsItems(hasValueIcon());
  const internal = {
    options,
    listbox,
    selection,
    store,
    changeValue: setValue,
    hasValueIcon,
    needsList,
    loadMore,
    matchMode: () => matchMode(options().filter ?? "contains"),
    // Whether no item matches. Composed items register once the content binds.
    isEmpty: (state) => (!!state.items || state.settled) && listbox.count() === 0,
    itemCount: () => listbox.count(),
    // The id aria-activedescendant points at, once that element is in the page.
    activeDescendant(state) {
      const { highlighted } = state;
      if (!state.open || state.focusInList || highlighted === null) {
        return void 0;
      }
      if (!listbox.element(highlighted)?.isConnected) {
        return void 0;
      }
      return optionId(id, highlighted);
    },
    formElement,
    keyOf: toKey,
    isSelected: selection.isSelected,
    labels: selection.labels,
    queueLabels: selection.queueLabels,
    serialized: selection.keys,
    arrowElement: () => element2("arrow"),
    // Web components read `default-value` as keys when items come later. Once
    // they arrive, a value that still names them takes their values, with no
    // change: it's still the default.
    adoptValue: (value) => store.set({ value }),
    setFormDisabled(formDisabled) {
      store.set({ formDisabled });
    },
    // The browser restores a disabled or read-only control too, as a native one.
    restore(saved) {
      selection.restore(
        saved,
        (value) => change("value", value, {
          reason: "restore"
        })
      );
    }
  };
  return {
    change,
    toKey,
    loadMore,
    listbox,
    selection,
    formElement,
    setValue,
    hasValueIcon,
    needsList,
    internal
  };
}
function activateOption(listbox, key, choose, event) {
  const el = listbox.element(key);
  if (el?.matches("a[href]")) {
    return el.click();
  }
  choose(key, event);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-keyboard.js
var PAGE = 10;
function listStep(event, { apple: apple2 }) {
  const { key } = event;
  if (key === "ArrowDown") {
    return event.metaKey ? "last" : 1;
  }
  if (key === "ArrowUp") {
    return event.metaKey ? "first" : -1;
  }
  if (key === "PageDown") {
    return PAGE;
  }
  if (key === "PageUp") {
    return -PAGE;
  }
  const emacs = apple2 && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  if (emacs && key === "n") {
    return 1;
  }
  if (emacs && key === "p") {
    return -1;
  }
}
function listKeyDown(event, {
  listbox,
  highlighted,
  choose,
  focusInput
}) {
  const step = event.key === "Home" ? "first" : event.key === "End" ? "last" : listStep(event, { apple: isApple() });
  if (step !== void 0) {
    event.preventDefault();
    return listbox.move(step, event);
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (highlighted === null) {
      return;
    }
    const el = listbox.element(highlighted);
    if (event.key === "Enter" && el?.matches("a[href]")) {
      return el.click();
    }
    return choose(highlighted, event);
  }
  if (isTypeaheadKey(event)) {
    focusInput();
  }
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox-keyboard.js
init_events();
function createComboboxKeyboard({
  store,
  listbox,
  selection,
  show,
  hide,
  choose,
  create,
  remove,
  itemLabelled,
  commitCustom,
  hasCreate,
  allowCustomValue,
  chips,
  inputElement,
  focusInput,
  highlightOnOpen
}) {
  function onInputKeyDown(event) {
    const { open } = store.get();
    const input2 = event.target;
    if (event.altKey && event.key === "ArrowDown" && !open) {
      event.preventDefault();
      show({ event, by: "keyboard" });
      return;
    }
    if (event.altKey && event.key === "ArrowUp") {
      event.preventDefault();
      hide({ reason: "escape-key", event });
      return;
    }
    const step = listStep(event, { apple: isApple() });
    if (step !== void 0) {
      return moveHighlight(event, step, open);
    }
    switch (event.key) {
      case "Enter": {
        const { multiple, query } = store.get();
        const adds = multiple && allowCustomValue() && !!query.trim();
        if (open || adds && !isComposing(event)) {
          onEnter(event);
        }
        return;
      }
      case "Tab":
        if (open) {
          hide({ reason: "focus-out", event });
        }
        return;
      case "Backspace":
        if (store.get().multiple && input2.value === "" && input2.selectionStart === 0 && selection.values().length) {
          event.preventDefault();
          remove(selection.values().at(-1), event);
        }
        return;
      case "ArrowLeft":
      case "ArrowRight":
        return focusLastChip(event, input2);
    }
  }
  function moveHighlight(event, step, open) {
    if (open) {
      event.preventDefault();
      return listbox.move(step, event);
    }
    if (step !== 1 && step !== -1) {
      return;
    }
    event.preventDefault();
    highlightOnOpen(step === -1 ? "last" : "first");
    show({ event, by: "keyboard" });
  }
  function onEnter(event) {
    const { highlighted, query, multiple, open } = store.get();
    event.preventDefault();
    if (open && highlighted !== null) {
      return activateOption(listbox, highlighted, choose, event);
    }
    const text = query.trim();
    const exact = text ? itemLabelled(text, listbox.entries()) : void 0;
    if (exact) {
      return choose(exact.key, event);
    }
    if (hasCreate()) {
      return create(event);
    }
    if (allowCustomValue() && commitCustom("input-change", event) && !multiple) {
      hide({ reason: "item-press", event });
    }
  }
  function onListKeyDown(event) {
    if (!store.get().focusInList || event.target === inputElement()) {
      return;
    }
    listKeyDown(event, {
      listbox,
      highlighted: store.get().highlighted,
      choose,
      focusInput
    });
  }
  function focusLastChip(event, input2) {
    const back = event.key === "ArrowLeft" !== isRTL(input2);
    if (!back || input2.selectionStart !== 0 || input2.selectionEnd !== 0) {
      return;
    }
    const last = chips().at(-1);
    if (!last) {
      return;
    }
    event.preventDefault();
    last.focus();
  }
  return { onInputKeyDown, onListKeyDown };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/text/labels.js
function labelElements(el) {
  const labels = el.labels;
  return labels && typeof labels.item === "function" ? [...labels] : [];
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/field-name.js
function fieldNameOf(el, id) {
  const labelledBy2 = el.getAttribute("aria-labelledby");
  if (labelledBy2 && labelledBy2 !== `${id}-label`) {
    return { labelledBy: labelledBy2 };
  }
  const labels = labelElements(el).map((label2) => label2.id).filter(Boolean);
  if (labels.length) {
    return { labelledBy: labels.join(" ") };
  }
  const label = el.getAttribute("aria-label");
  return label ? { label } : null;
}
function bindFieldName(el, store, id) {
  const read = () => later(store, (draft) => {
    const next2 = fieldNameOf(el, id);
    if (JSON.stringify(next2) !== JSON.stringify(store.get().fieldName)) {
      draft.fieldName = next2;
    }
  });
  read();
  const observer = typeof MutationObserver === "undefined" ? void 0 : new MutationObserver(read);
  observer?.observe(el, { attributeFilter: ["aria-labelledby", "aria-label"] });
  return () => observer?.disconnect();
}
function listName(state, id) {
  const named2 = state.labeled ? null : state.fieldName;
  return {
    "aria-labelledby": state.labeled ? `${id}-label` : named2 && "label" in named2 ? void 0 : named2?.labelledBy ?? `${id}-input`,
    "aria-label": named2 && "label" in named2 ? named2.label : void 0
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-steps.js
function unopened(reason, event) {
  return popupResult(
    Promise.resolve({
      reason,
      source: changeSource(reason, event)
    })
  );
}
function createOpenSteps(config) {
  const { popup, store, rules: rules2 = {} } = config;
  const imperative = "imperative";
  const triggerPress = "trigger-press";
  let pending2;
  let requested;
  let openAnchor;
  popup.observe((open) => {
    const closed2 = open ? void 0 : requested ?? { reason: imperative, source: "programmatic" };
    requested = void 0;
    if (!closed2) {
      return;
    }
    pending2?.resolve(closed2);
    pending2 = void 0;
    return closed2;
  });
  config.onDestroy(() => {
    pending2?.resolve({ reason: "unmount", source: "programmatic" });
    pending2 = void 0;
  });
  function result(signal) {
    if (!pending2) {
      let resolve;
      const promise = popupResult(
        new Promise((done) => resolve = done)
      );
      pending2 = { promise, resolve };
    }
    if (signal && !signal.aborted) {
      const abort = () => popup.requestClose("imperative");
      signal.addEventListener("abort", abort, { once: true });
      pending2.promise.then(() => signal.removeEventListener("abort", abort));
    }
    return pending2.promise;
  }
  let changingTo;
  const change = (open, details) => {
    const before = changingTo;
    changingTo = open;
    try {
      return config.change(open, details);
    } finally {
      changingTo = before;
    }
  };
  function show(request = {}, openReason) {
    return attempt(request, openReason).result;
  }
  function attempt(request, openReason) {
    const { event, signal } = request;
    if (signal?.aborted) {
      return { opened: false, result: unopened(imperative) };
    }
    const payloadReason = request.reason ?? (event ? triggerPress : imperative);
    const reason = openReason ?? payloadReason;
    const settled = { ...request, reason, payloadReason };
    let opened = false;
    const open = (by = request.by ?? "imperative") => {
      openAnchor = request.anchor;
      const restorePayload = config.payload?.opening(
        request.trigger,
        request.payload,
        {
          reason: payloadReason,
          event
        }
      );
      popup.opening(by, event);
      opened = change(true, { reason, event });
      if (!opened) {
        restorePayload?.();
      }
      return opened;
    };
    if (store.get().open) {
      if (popup.opener() === "hover" && request.by !== "hover") {
        popup.opening(request.by ?? "imperative", event);
      }
      if (request.trigger === void 0 && config.payload?.reopening(request, { reason: payloadReason }) && request.anchor) {
        openAnchor = request.anchor;
      }
      rules2.reopen?.(settled, open);
      return { opened, result: result(signal) };
    }
    if (rules2.open) {
      rules2.open(settled, open);
    } else {
      open();
    }
    return {
      opened,
      result: opened ? result(signal) : unopened(reason, event)
    };
  }
  function hide(request = {}) {
    if (!store.get().open) {
      return false;
    }
    const { event, returnValue } = request;
    const reason = request.reason ?? imperative;
    if (config.dismissal && !config.dismissal.allows(reason, event)) {
      return false;
    }
    let closed2 = false;
    const close = () => {
      requested = { reason, source: changeSource(reason, event), returnValue };
      popup.returnFocus(request.focus ?? config.returnFocus ?? true);
      const changed2 = change(false, {
        reason,
        event,
        ...returnValue !== void 0 && { returnValue }
      });
      if (!changed2) {
        popup.returnFocus(true);
        requested = void 0;
      }
      closed2 = changed2;
      return changed2;
    };
    if (rules2.close) {
      rules2.close({ ...request, reason }, close);
    } else {
      close();
    }
    return closed2;
  }
  function takeOver({
    trigger,
    payload,
    anchor,
    reason,
    event
  }) {
    openAnchor = anchor;
    config.payload?.handOver(trigger, payload, { reason, event });
  }
  const showFor = (reason, event) => attempt(
    { reason: imperative, event },
    reason
  ).opened;
  return {
    // The controller's methods. Components add `focus` and `getPayload` themselves, so lists don't expose a payload.
    api: {
      isOpen: () => store.get().open,
      setOpen: (open, { reason, event } = {}) => open !== (changingTo ?? store.get().open) && (open ? showFor(reason, event) : hide({ reason, event })),
      // An app's event is no trigger's, so the reason stays "imperative" unless it names one.
      open: (options = {}) => show({ ...options, reason: options.reason ?? imperative }),
      close: ({
        reason,
        event,
        returnValue
      } = {}) => hide({ reason, event, returnValue }),
      toggle: ({ reason, event } = {}) => store.get().open ? hide({ reason, event }) : showFor(reason, event)
    },
    show,
    attempt,
    hide,
    takeOver,
    // The next close, for an `open()` that opened the popup its own way.
    result,
    // A controller's or a take-over's anchor. The component falls back to its own.
    anchor: () => openAnchor
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/create-popup.js
function createPopup(primitiveContext, config) {
  const context2 = primitiveContext;
  const { store, element: element2, options } = context2;
  const { preset } = config;
  const contentSlot = config.slot ?? "content";
  const triggerSlot = config.trigger ?? "trigger";
  const change = createChange(context2);
  const contentProps = (key) => key !== void 0 && context2.props(contentSlot, key) || elements(context2, contentSlot)[0]?.props || context2.props(contentSlot) || {};
  const triggerElement = () => {
    if (rules2?.trigger) {
      return rules2.trigger();
    }
    const key = store.get().trigger;
    return key !== null && element2(triggerSlot, key) || element2(triggerSlot);
  };
  let goneAtOpen = null;
  let onlyTrigger;
  const openedFrom = () => {
    const key = store.get().trigger;
    if (rules2?.trigger || key === null || key === goneAtOpen) {
      return triggerElement();
    }
    const only = onlyTrigger ?? elements(context2, triggerSlot).length <= 1;
    return element2(triggerSlot, key) ?? (only ? element2(triggerSlot) : void 0);
  };
  let wasOpen = store.get().open;
  store.subscribe(() => {
    const { open, trigger } = store.get();
    if (open === wasOpen) {
      return;
    }
    wasOpen = open;
    if (!open) {
      return;
    }
    goneAtOpen = trigger !== null && !element2(triggerSlot, trigger) ? trigger : null;
    onlyTrigger = elements(context2, triggerSlot).length <= 1;
  });
  function nextTrigger(except) {
    for (const part of context2.parts()) {
      if (part.slot === triggerSlot && part.key !== except && part.el?.isConnected) {
        return part.key;
      }
    }
  }
  const core = {
    label: context2.label,
    role: config.role ?? preset.role,
    store,
    options,
    onOptions: context2.onOptions,
    onDestroy: context2.onDestroy,
    element: element2,
    parts: context2.parts,
    preset,
    // The layer and the steps are made last, since they call the features,
    // which reach them through these once something happens.
    get popup() {
      return popup;
    },
    get control() {
      return control;
    },
    triggerElement,
    triggerSlot,
    nextTrigger,
    // Before any binds, like on a server, the first rendered.
    firstTrigger() {
      for (const part of context2.parts()) {
        if (part.slot === triggerSlot) {
          return nextTrigger() ?? part.key;
        }
      }
    },
    triggerDisabled: (key) => !!context2.props(triggerSlot, key)?.disabled,
    contentProps
  };
  const rules2 = core.rules = config.rules?.(core);
  const dismissal = preset.dismissal?.(options, rules2);
  const presentation = preset.presentation?.(core, dismissal);
  const press2 = preset.press?.(core);
  const group = preset.group?.(core);
  const hover = preset.hover?.(core, group);
  const focus = preset.focus?.(core);
  const triggerName2 = preset.triggerName?.(core);
  const modality2 = preset.modality?.(core);
  preset.resetStyles?.prepare(context2.label, contentSlot);
  preset.placement?.prepare();
  function modalOf(arriving, state) {
    if (preset.modal === void 0) {
      return;
    }
    return {
      modal: arriving.modal ?? (state.presentation === "sheet" ? true : preset.modal)
    };
  }
  function updateModal() {
    const patch = modalOf(options(), store.get());
    if (patch) {
      store.set(patch);
    }
  }
  function dismiss(reason, details) {
    if (rules2?.dismiss) {
      rules2.dismiss(reason, details);
    } else {
      control.hide({ reason, ...details });
    }
  }
  const popup = createPopupLayer({
    ...config.behavior,
    preset: preset.behavior,
    position: preset.placement?.position,
    owner: { component: context2.label, id: context2.id },
    store,
    trigger: triggerElement,
    returnTrigger: openedFrom,
    contains: (target, event) => rules2?.contains ? rules2.contains(target, event) : !!triggerElement()?.contains(target) || !!press2?.contains(target, event),
    close: dismiss,
    modal: () => rules2?.modal?.() ?? modalTriple(store.get().modal),
    parent: () => rules2?.parent?.(),
    persistent: () => rules2?.persistent?.() ?? [],
    finalFocus: () => contentProps().finalFocus,
    takesEscape: rules2?.takesEscape,
    onEscape: (event) => rules2?.onEscape ? rules2.onEscape(event) : dismiss("escape-key", { event, focus: true }),
    onShow(layer) {
      const cleanup = rules2?.onShow?.(layer);
      const el = modality2 && popup.element();
      if (!el) {
        return cleanup;
      }
      const untrack = modality2(el);
      return () => {
        cleanup?.();
        untrack();
      };
    },
    onOpenChange(open, closed2) {
      rules2?.onOpenChange?.(open, closed2);
      group?.change(open);
      hover?.change(open);
      if (open) {
        presentation?.open();
        updateModal();
        return;
      }
      hover?.clear();
      focus?.clear();
    },
    onOpenChangeComplete(open, closed2) {
      rules2?.onOpenChangeComplete?.(open, closed2);
      options().onOpenChangeComplete?.(open);
    }
  });
  const control = createOpenSteps({
    dismissal,
    popup,
    store,
    payload: preset.payload?.(
      store,
      (payload, details) => change("payload", payload, details)
    ),
    change: (open, details) => change("open", open, { ...details, ...rules2?.details?.() }),
    onDestroy: context2.onDestroy,
    // Read on every close, once the rules exist.
    get returnFocus() {
      return rules2?.returnFocus;
    },
    rules: {
      // A pending hover open or close never fires once something else opens it.
      open(request, open) {
        hover?.clear();
        group?.opening(request.event);
        if (rules2?.open) {
          rules2.open(request, open);
        } else {
          open();
        }
      },
      // Another trigger that shares the open popup takes it over, with its payload.
      reopen(request) {
        hover?.clear();
        if (rules2?.reopen) {
          return rules2.reopen(request);
        }
        const { trigger, payload, payloadReason, event } = request;
        if (trigger !== void 0 && trigger !== store.get().trigger) {
          control.takeOver({ trigger, payload, reason: payloadReason, event });
        }
      },
      close(request, close) {
        hover?.closing();
        return rules2?.close ? rules2.close(request, close) : close();
      }
    }
  });
  updateModal();
  deriveFromOptions(
    context2,
    ["modal"],
    (synced, state, arriving) => modalOf(arriving, { ...state, ...synced })
  );
  let modalShown = store.get().modal;
  store.subscribe(() => {
    const { modal } = store.get();
    if (modal === modalShown) {
      return;
    }
    modalShown = modal;
    popup.updateModal();
  });
  const features = {
    dismissal,
    presentation,
    press: press2,
    group,
    hover,
    focus,
    triggerName: triggerName2,
    rules: rules2
  };
  const controller = {
    ...control.api,
    setOpen(open, options2) {
      if (!open) {
        hover?.clear();
        focus?.clear();
      }
      return control.api.setOpen(open, options2);
    },
    getPayload: () => store.get().payload,
    focus: () => triggerElement()?.focus()
  };
  return {
    ...controller,
    // Internal. Used by parts and adapters: the core the features share, with
    // them and what the parts call.
    internal: Object.assign(core, features)
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/dismissal.js
function createDismissal(options, rules2 = {}) {
  const dismissible = () => options().dismissible !== false;
  const attempt = (reason, event) => options().onDismissAttempt?.({
    reason,
    event
  });
  return {
    allows(reason, event) {
      const refused = rules2.refusal?.(reason) ?? (isDismissal(reason) && !dismissible() ? "attempt" : void 0);
      if (!refused) {
        return true;
      }
      if (refused === "attempt" && reason !== "focus-out" && reason !== "window-blur") {
        attempt(reason, event);
        rules2.refused?.(reason);
      }
      return false;
    },
    sheet: {
      dismissible,
      onDismissAttempt: (event) => attempt("swipe", event)
    }
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-features.js
init_env();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/focus/roving-focus.js
var stops = /* @__PURE__ */ new WeakMap();
function rovingStopOf(el) {
  return stops.get(el)?.();
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/text/apart.js
function apart(el, name) {
  const display2 = el.ownerDocument.defaultView?.getComputedStyle(el).display;
  return !!display2 && display2 !== "inline" && (!display2.startsWith("inline") || !!name.trim());
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/text/accessible-name.js
var implicitRoles = [
  ["button", "button"],
  ["a[href]", "link"],
  ["input[type=checkbox][switch]", "switch"],
  ["input[type=checkbox]", "checkbox"],
  ["input[type=radio]", "radio"],
  ["input[type=range]", "slider"],
  ["dialog", "dialog"],
  ["h1, h2, h3, h4, h5, h6", "heading"]
];
var namedByContent = /* @__PURE__ */ new Set([
  "button",
  "cell",
  "checkbox",
  "columnheader",
  "gridcell",
  "heading",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "row",
  "rowheader",
  "switch",
  "tab",
  "treeitem"
]);
function roleOf(el) {
  const explicit = el.getAttribute("role")?.trim().split(/\s+/)[0];
  if (explicit) {
    return explicit;
  }
  return implicitRoles.find(([selector]) => el.matches(selector))?.[1] ?? "";
}
function isHidden(el) {
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") {
    return true;
  }
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return style?.display === "none" || style?.visibility === "hidden";
}
function byId(el, id) {
  const root = el.getRootNode();
  return root.getElementById?.(id) ?? null;
}
function labelledByOf(el) {
  return (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => id && byId(el, id)).filter((label) => !!label).map((label) => label.getAttribute("aria-label") ?? contentOf(label, true)).join(" ");
}
function embeddedName(el) {
  if (el.localName === "img") {
    return el.getAttribute("alt") ?? "";
  }
  if (el.localName === "fieldset") {
    const legend = [...el.children].find(
      (child) => child.localName === "legend"
    );
    return legend ? contentOf(legend) : "";
  }
  if (el.localName !== "svg") {
    return "";
  }
  return [...el.children].find((child) => child.localName === "title")?.textContent ?? "";
}
function nameWithin(el, labelling, hidden2) {
  if (el.matches("input, select, textarea")) {
    return "";
  }
  const own = !labelling && labelledByOf(el) || el.getAttribute("aria-label")?.trim() || embeddedName(el);
  if (own) {
    return ` ${own} `;
  }
  if (el.localName === "svg") {
    return "";
  }
  const content = contentOf(el, labelling, hidden2);
  const title = el.getAttribute("title");
  return content || (title ? ` ${title} ` : "");
}
function contentOf(el, labelling = false, hidden2) {
  let text = "";
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.nodeValue;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      hidden2 ??= isHidden(el);
      if (!hidden2 && isHidden(node)) {
        continue;
      }
      const name = nameWithin(node, labelling, hidden2);
      text += apart(node, name) ? ` ${name} ` : name;
    }
  }
  return text;
}
var collapse = (text) => text.replace(/\s+/g, " ").trim();
var labelsOf2 = (el) => labelElements(el).map((label) => contentOf(label)).join(" ");
var ariaLabelOf = (el) => el.getAttribute("aria-label") ?? "";
var contentNameOf = (el) => namedByContent.has(roleOf(el)) ? contentOf(el) : "";
var titleOf = (el) => el.getAttribute("title") ?? "";
var nameSources = [
  labelledByOf,
  ariaLabelOf,
  labelsOf2,
  embeddedName,
  contentNameOf,
  titleOf
];
function firstName(el, sources) {
  for (const source of sources) {
    const name = collapse(source(el));
    if (name) {
      return name;
    }
  }
  return "";
}
function accessibleName(el) {
  return firstName(el, nameSources);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-features.js
function initialFocusTarget(content, setting = "auto", preferred) {
  if (setting === "none") {
    return;
  }
  if (setting === "content") {
    return content;
  }
  if (setting === "auto") {
    const first = composedTabbables(content)[0];
    const stop = first && rovingStopOf(first);
    return preferred?.() ?? (stop && composedContains(content, stop) ? stop : first) ?? content;
  }
  if (typeof setting === "function") {
    return setting() ?? content;
  }
  if (typeof setting === "string") {
    return content.querySelector(setting) ?? content;
  }
  return isBrowser && setting instanceof HTMLElement ? setting : content;
}
function contentAnchor(el, setting, fallback) {
  if (typeof setting !== "string") {
    return setting ?? fallback();
  }
  const root = el.getRootNode();
  const own = root === el.ownerDocument ? null : root.querySelector(setting);
  return own ?? el.ownerDocument.querySelector(setting);
}
function placementOptions(props, defaults2, arrow) {
  return {
    side: props.side ?? defaults2.side ?? "bottom",
    align: props.align ?? defaults2.align,
    sideOffset: props.sideOffset ?? defaults2.sideOffset ?? 4,
    alignOffset: props.alignOffset ?? defaults2.alignOffset ?? 0,
    collisionPadding: props.collisionPadding,
    arrow,
    arrowPadding: props.arrowPadding
  };
}
var placement = {
  position,
  prepare: () => whenKept(preparePosition),
  anchor: contentAnchor,
  options: placementOptions
};
function pressOpening(core) {
  const { store, preset } = core;
  function press2(key, props, event) {
    if (props.disabled) {
      return;
    }
    const by = openerOf(event);
    if (!store.get().open) {
      return core.control.show({
        event,
        by,
        reason: "trigger-press",
        trigger: key,
        payload: props.payload
      });
    }
    const active2 = store.get().trigger;
    if (active2 !== null && active2 !== key) {
      return core.control.takeOver({
        trigger: key,
        payload: props.payload,
        reason: "trigger-press",
        event
      });
    }
    if (core.popup.opener() === "hover") {
      return core.control.show({ event, by });
    }
    core.control.hide({ reason: "trigger-press", event });
  }
  return {
    press: press2,
    // A press on another trigger takes the popup over instead of closing and
    // reopening it. Focus moving there still leaves it.
    contains: (target, event) => !!event && elements(core, core.triggerSlot).some(
      ({ el, props }) => el.contains(target) && !props.disabled
    ),
    initialFocus: initialFocusTarget,
    // Named by its title, else its own `aria-label`, else its trigger. Until
    // the content binds, as on the server, the trigger names it: a title may
    // not render, and a missing one would leave it with no name at all.
    contentAttrs: (state, id, role) => ({
      "aria-labelledby": role ? state.titled ? `${id}-title` : state.named ? void 0 : `${id}-trigger` : void 0,
      "aria-describedby": state.described ? `${id}-description` : void 0,
      "aria-modal": (role === "dialog" || role === "alertdialog") && state.modal === true ? "true" : void 0,
      "data-presentation": preset.presentation && state.presentation
    }),
    // A button that says what kind of popup it opens, and whether it's open.
    // Content without a role, like a navigation menu's panel, is no popup to name.
    triggerAttrs(state, id, key, props, role) {
      const haspopup = role === "menu" || role === "listbox" ? role : role && "dialog";
      return {
        ...popupTriggerAttrs(
          state,
          id,
          haspopup ?? "",
          key,
          core.firstTrigger()
        ),
        "aria-haspopup": haspopup,
        type: "button",
        ...disabledTriggerAttrs(props)
      };
    }
  };
}
var nameOf = (el) => el && accessibleName(el) || void 0;
function triggerName(core) {
  return {
    // Only a dialog that makes the page inert is modal to assistive
    // technology. One that only traps focus leaves the page usable.
    contentAttrs: (state, id) => ({
      "aria-labelledby": state.titled !== false ? `${id}-title` : void 0,
      "aria-label": state.titled === false ? nameOf(core.triggerElement()) : void 0,
      "aria-modal": state.modal === true ? "true" : void 0
    })
  };
}
var resetSelectors = /* @__PURE__ */ new Map();
function selectorsFor(name, contentSlot) {
  const key = `${name}-${contentSlot}`;
  let known = resetSelectors.get(key);
  if (!known) {
    known = [`[data-slot="${key}"]`, `[data-slot="${name}-backdrop"]`];
    resetSelectors.set(key, known);
  }
  return known;
}
var styleReset = {
  // Written ahead of the first open, once the instance is kept, so never on
  // a server, from the names the parts' `data-slot` has unless the primitive
  // has a `label`. Binding writes each part's own anyway.
  prepare(name, contentSlot) {
    const known = selectorsFor(name, contentSlot);
    whenKept(() => prepareReset(known));
  },
  prepareClient(name, contentSlot) {
    prepareReset(selectorsFor(name, contentSlot));
  },
  bind(el) {
    resetPopoverStyles(el.ownerDocument, [
      `[data-slot="${el.getAttribute("data-slot")}"]`
    ]);
  }
};

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-modality.js
function popupModality(core) {
  return (el) => trackModality(
    el,
    modalityOf(core.popup.opener()),
    () => core.rules?.modalityKeys ? core.rules.modalityKeys() : [core.triggerElement()]
  );
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-payload.js
function createPopupPayload(store, change) {
  return {
    // Call before an open fires `onOpenChange`, so it reads the new payload.
    // Returns what puts the trigger and payload back, for an open that was canceled.
    opening(trigger, payload, details) {
      const previous = {
        trigger: store.get().trigger,
        payload: store.get().payload
      };
      if (trigger !== void 0) {
        store.set({ trigger });
      }
      change(payload, details);
      return () => {
        store.set({ trigger: previous.trigger });
        if (!change(previous.payload, details)) {
          store.set({ payload: previous.payload });
        }
      };
    },
    // Another trigger takes the open popup over, with its own payload.
    handOver(trigger, payload, details) {
      store.set({ trigger });
      change(payload, details);
    },
    // A controller opens the popup while it's open. A payload it passes
    // replaces the current one, like a handover, and the trigger key stays, as
    // when a controller opens it closed. Without a payload nothing changes.
    // Returns whether the payload changed, so the caller can move its anchor too.
    reopening(openOptions, details) {
      return "payload" in openOptions && change(openOptions.payload, details);
    }
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/presentation.js
init_events();
init_env();
var loading;
var load = () => loading ??= Promise.resolve().then(() => (init_sheet_presentation(), sheet_presentation_exports));
var matches = (query) => isBrowser && typeof matchMedia === "function" && matchMedia(query).matches;
function matchesSheet() {
  return matches("(max-width: 640px) and (pointer: coarse)");
}
function createPresentation(store, layer, setting, fallback, dismissal) {
  const resolve = () => {
    const value2 = setting();
    return value2 === "sheet" || value2 === "auto" && matchesSheet() ? "sheet" : fallback;
  };
  const open = () => store.set({ presentation: resolve() });
  const value = setting();
  if (value === "sheet") {
    open();
  }
  if (isBrowser && !loading && (value === "sheet" || value === "auto" && matches("(pointer: coarse)"))) {
    ;
    (window.requestIdleCallback ?? setTimeout)(
      () => load().then((sheet) => sheet.prepareVariables())
    );
  }
  return {
    open,
    /** How it would present if it opened now. */
    resolve,
    bind(el, config) {
      const popup = layer();
      if (setting() === "auto" && popup.opener() === "initial" && store.get().open) {
        queueMicrotask(open);
      }
      if (store.get().presentation !== "sheet") {
        return popup.bind(el, config);
      }
      let cleanup;
      let cancelled = false;
      const hide = () => el.hidden || (el.hidden = true);
      const hidden2 = new MutationObserver(hide);
      const show = (present2) => {
        hidden2.disconnect();
        if (!cancelled) {
          cleanup = present2();
        }
      };
      load().then(
        ({ presentSheet: presentSheet2 }) => show(
          () => presentSheet2(el, popup, { ...dismissal?.sheet, ...config })
        ),
        () => show(() => popup.bind(el, config))
      );
      hide();
      hidden2.observe(el, { attributeFilter: ["hidden"] });
      const unregister = registerPopupElement(el);
      return () => {
        cancelled = true;
        hidden2.disconnect();
        unregister();
        cleanup?.();
      };
    }
  };
}
var sheetSnapPoints = [0.5, 1];
function bindSheetInput(el, link) {
  const { store } = link;
  if (held3.get(store) && store.get().presentation === "sheet" && sourceOf() !== "touch") {
    queueMicrotask(() => el.isConnected && el.focus({ preventScroll: true }));
  }
  held3.delete(store);
  const offs = [
    on(
      el,
      "touchend",
      (event) => {
        if (store.get().open || !event.cancelable || link.presentation.resolve() !== "sheet") {
          return;
        }
        event.preventDefault();
        link.open(event);
      },
      { passive: false }
    ),
    on(el, "focus", () => held3.set(store, true)),
    on(el, "blur", (event) => event.relatedTarget && held3.set(store, false))
  ];
  return () => {
    offs.forEach((off) => off());
    if (activeElement(el.ownerDocument) === el) {
      held3.set(store, true);
    }
  };
}
var held3 = /* @__PURE__ */ new WeakMap();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-presets.js
function sheetPresentation(core, dismissal) {
  const dialog2 = core.preset.behavior === "dialog";
  if (dialog2) {
    core.store.set({ presentation: "dialog" });
  }
  return createPresentation(
    core.store,
    () => core.popup,
    () => core.rules?.presentation ? core.rules.presentation() : core.options().presentation,
    dialog2 ? "dialog" : "popover",
    dismissal
  );
}
var dialogPreset = {
  payload: createPopupPayload,
  behavior: "dialog",
  role: "dialog",
  dismissal: createDismissal,
  modal: true,
  presentation: sheetPresentation,
  press: pressOpening,
  triggerName,
  resetStyles: styleReset
};
var alertDialogPreset = {
  payload: createPopupPayload,
  behavior: "dialog",
  role: "alertdialog",
  dismissal: createDismissal,
  press: pressOpening,
  triggerName,
  resetStyles: styleReset
};
var comboboxPreset = {
  behavior: "combobox",
  modal: false,
  dismissal: createDismissal,
  placement,
  presentation: sheetPresentation,
  modality: popupModality
};

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox-api.js
init_announce();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/composition.js
init_events();
init_env();
var hangul = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
function composingInput(store, event, filterText) {
  const composing = !!event && isComposing(event) && !isAndroid() && !hangul.test(event.data ?? "");
  const held5 = store.get().composingFrom !== null;
  if (composing && !held5) {
    store.set({ composingFrom: filterText() });
  } else if (!composing && held5) {
    store.set({ composingFrom: null });
  }
  return composing;
}
function endComposition(context2, store, key, value, event) {
  if (store.get().composingFrom === null) {
    return;
  }
  store.set({ composingFrom: null });
  const details = createDetails(
    { reason: "input-change", event, composing: false },
    changeSource("input-change", event)
  );
  log(context2, key, value, details);
  const callback = context2.options()[callbackName(key, "Change")];
  if (typeof callback === "function") {
    callback(value, details);
  }
  watchers.change?.(context2.id, key, value, details, value);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox-api.js
var CREATE = "\0create";
var controlSlots = ["input", "chips", "trigger", "clear", "label"];
function initialQuery(options, value, rendered2) {
  const first = listOf(value)[0];
  if (first === void 0 || options.multiple) {
    return "";
  }
  const toKey = (item) => itemKey(item, options.itemToValue);
  const key = toKey(first);
  return options.itemToLabel?.(first) ?? (options.items && flattenData(options.items, toKey).find((entry) => entry.key === key)?.label) ?? rendered2?.(key) ?? (typeof first === "string" ? first : key);
}
function initialComboboxState(options) {
  const base = initialListControlState(options);
  return {
    ...base,
    query: options.query ?? options.defaultQuery ?? initialQuery(options, base.value),
    dirty: false,
    labeled: false,
    fieldName: null,
    inlineInput: false,
    inputBesideTrigger: false,
    maxSelected: options.maxSelected,
    pending: false,
    error: void 0,
    visibleChips: null
  };
}
function syncComboboxState(options) {
  return {
    ...syncListControlState(options),
    maxSelected: options.maxSelected
  };
}
function announceRemoved(label, announcement) {
  const message = (announcement ?? describeList)({ type: "removed", label });
  if (message) {
    announce(message);
  }
}
function comboboxApiBody(context2) {
  const { id, store, options, element: element2 } = context2;
  deriveOpen(
    context2,
    ["highlighted", "focusInList"],
    (open) => open ? void 0 : { highlighted: null, focusInList: false }
  );
  deriveFromOptions(context2, ["query"], (synced, state, next2) => {
    if (state.dirty || next2.multiple || next2.query !== void 0 || committing) {
      return;
    }
    if ("value" in synced && synced.value !== state.value) {
      const label2 = initialQuery(next2, synced.value, listbox.labelOf);
      if (label2 === state.query) {
        return;
      }
      shownQuery = { from: state.query, to: label2 };
      return { query: label2 };
    }
    if (synced.items === state.items) {
      return;
    }
    const first = listOf(state.value)[0];
    if (first === void 0) {
      return;
    }
    const label = initialQuery(next2, first, listbox.labelOf);
    if (label !== state.query && (state.query === itemKey(first, next2.itemToValue) || state.query === initialQuery({ ...next2, items: state.items }, first, listbox.labelOf))) {
      return { query: label };
    }
  });
  let committing = false;
  let pendingHighlight = null;
  let placed = null;
  let settling = false;
  let shownQuery = null;
  let session = 0;
  let clearedValue = null;
  const inputElement = () => element2("input");
  const anchorElement = () => element2("chips") ?? element2("input");
  const contentElement = () => popup.element() ?? element2("content");
  const touchPress = createTouchPress();
  context2.onDestroy(touchPress.cancel);
  const editable = () => {
    const state = store.get();
    return !isDisabled(state) && !state.readOnly;
  };
  let emptyBeforeComposition = false;
  const listView = () => {
    const { query, dirty, multiple, composingFrom } = store.get();
    return {
      query: composingFrom ?? (multiple || dirty ? query : ""),
      empty: composingFrom === null ? !query.trim() : emptyBeforeComposition
    };
  };
  let exitView = null;
  let choiceView = null;
  const shownView = () => {
    const { open, mounted } = store.get();
    if (open || !mounted) {
      exitView = null;
      return listView();
    }
    return exitView ??= choiceView ?? listView();
  };
  const filterQuery = () => shownView().query;
  const listControl = createListControl(context2, {
    focus: () => store.get().focusInList ? "real" : "virtual",
    showEmpty: () => shownView().empty,
    filter: () => options().filter ?? "contains",
    query: filterQuery,
    contentElement,
    blocked: (entry, selection2) => {
      const { multiple, maxSelected } = store.get();
      return !entry.pinned && multiple && maxSelected !== void 0 && selection2.values().length >= maxSelected && !selection2.isSelected(entry.key, entry.value);
    },
    skip: (key) => key.startsWith("\0")
  });
  const { change, toKey, listbox, selection, setValue, needsList } = listControl;
  const maxReached = () => {
    const { multiple, maxSelected } = store.get();
    return multiple && maxSelected !== void 0 && selection.values().length >= maxSelected;
  };
  keepListing(store, listbox, {
    entry: (key, value) => selection.isSelected(key, value) ? "s" : maxReached() ? "f" : "",
    selectedKeys: () => options().isItemEqualToValue || maxReached() ? void 0 : selection.keys(),
    inputs: () => [
      store.get().value,
      store.get().multiple,
      store.get().maxSelected
    ]
  });
  const hooks = {};
  function ownsElement(target) {
    return controlSlots.some(
      (slot) => elements(context2, slot).some(({ el }) => el.contains(target))
    );
  }
  const kit = createPopup(context2, {
    preset: comboboxPreset,
    rules: () => ({
      trigger: anchorElement,
      // Focus is in the input already.
      returnFocus: false,
      contains: (target) => ownsElement(target),
      onOpenChange(open, closed2) {
        if (open) {
          return;
        }
        session++;
        pendingHighlight = placed = null;
        store.set({ highlighted: null, focusInList: false });
        if (closed2) {
          revertQuery(closed2.reason);
        }
      },
      modalityKeys: () => [inputElement()],
      open({ event, by }, open) {
        if (!editable()) {
          return;
        }
        const openedBy = by === "touch" && presentation.resolve() !== "sheet" ? "pointer" : by ?? "imperative";
        store.set({
          focusInList: opensIntoList(event) && event?.target !== inputElement()
        });
        open(openedBy);
      },
      // Unless it left, or a screen reader moved it into the list, which hands it back to the input.
      close(_, close) {
        const inList = store.get().focusInList && !!contentElement()?.contains(document.activeElement);
        close();
        const input2 = inputElement();
        if (inList && input2 && !store.get().open) {
          restoreFocus(input2);
        }
      }
    })
  });
  const { control, popup } = kit.internal;
  const presentation = kit.internal.presentation;
  const { show, hide } = control;
  function setQuery(query, {
    reason = "imperative",
    event,
    dirty = false,
    composing = false
  } = {}) {
    store.set({ dirty });
    return change("query", query, { reason, event, composing });
  }
  function reportQuery({ from, to }) {
    const details = createDetails(
      { reason: "imperative", composing: false },
      changeSource("imperative")
    );
    log(context2, "query", to, details);
    options().onQueryChange?.(to, details);
    watchers.change?.(id, "query", to, details, from);
  }
  function commit2(value, reason, event) {
    committing = true;
    try {
      return setValue(value, { reason, event });
    } finally {
      committing = false;
    }
  }
  function selectedLabel() {
    const value = selection.values()[0];
    return value === void 0 ? "" : selection.labelOf(value);
  }
  function commitCustom(reason, event) {
    const query = store.get().query.trim();
    if (!query) {
      return false;
    }
    listbox.remember(toKey(query), query, query);
    if (store.get().multiple) {
      if (!selection.isSelected(toKey(query), query) && !maxReached()) {
        setValue([...selection.values(), query], {
          reason: "input-change",
          event
        });
      }
      if (!options().keepQuery) {
        setQuery("", { reason, event });
      }
      return true;
    }
    if (commit2(query, "input-change", event)) {
      store.set({ dirty: false });
    } else {
      setQuery(selectedLabel(), { reason, event });
    }
    return true;
  }
  function revertQuery(reason) {
    const cleared = clearedValue;
    clearedValue = null;
    const { dirty, multiple } = store.get();
    if (!multiple && dirty && options().allowCustomValue && commitCustom(reason)) {
      return;
    }
    if (multiple) {
      if (!options().keepQuery && store.get().query) {
        setQuery("", { reason });
      }
      return;
    }
    if (!dirty) {
      return;
    }
    if (cleared && reason === "escape-key" && !selection.values().length) {
      commit2(cleared.value, "escape-key");
    }
    setQuery(selectedLabel(), { reason });
  }
  function autoTarget() {
    const mode = options().autoHighlight;
    const list = listbox.entries().filter((entry) => !isSelectAll(entry.key) && !entry.disabled);
    const items = list.filter((entry) => !entry.pinned);
    if (filterQuery()) {
      return mode ? (items[0] ?? list[0])?.key ?? null : void 0;
    }
    if (mode !== "always" && mode !== "selected") {
      return void 0;
    }
    const selected = items.find(
      (entry) => selection.isSelected(entry.key, entry.value)
    );
    if (mode === "selected") {
      return selected?.key;
    }
    return (selected ?? items[0])?.key ?? null;
  }
  function settleHighlight(fresh = true) {
    const current = store.get().highlighted;
    const kept = current !== null && listbox.entries().some((entry) => entry.key === current);
    const target = autoTarget();
    const follows = target !== void 0 && (fresh || !kept || current === placed);
    const next2 = follows ? target : kept ? current : null;
    settling = true;
    try {
      if (next2 !== current) {
        listbox.highlight(next2);
      }
    } finally {
      settling = false;
    }
    if (follows) {
      placed = target;
    }
  }
  function choose(key, event) {
    if (key === CREATE) {
      return hooks.create?.(event);
    }
    if (isSelectAll(key)) {
      if (editable()) {
        hooks.choose?.(key, event);
      }
      return;
    }
    const entry = listbox.find(key);
    const state = store.get();
    if (!entry || listbox.disabled(entry) || !editable()) {
      return;
    }
    listbox.remember(key, entry.label, entry.value);
    if (state.multiple) {
      if (!setValue(selection.toggled(key, entry.value), {
        reason: "item-press",
        event
      })) {
        return;
      }
      if (!options().keepQuery && state.query) {
        setQuery("", { reason: "item-press", event });
      } else {
        store.set({ dirty: false });
      }
      return;
    }
    choiceView = listView();
    try {
      const chosen = commit2(entry.value, "item-press", event);
      setQuery(chosen ? entry.label : selectedLabel(), {
        reason: "item-press",
        event
      });
      hide({ reason: "item-press", event });
    } finally {
      choiceView = null;
    }
  }
  function remove(value, event) {
    if (!editable()) {
      return;
    }
    if (setValue(selection.without(toKey(value)), {
      reason: "remove-press",
      event
    })) {
      announceRemoved(selection.labelOf(value), options().announcement);
    }
  }
  function itemLabelled(query, candidates2) {
    const needle = normalize(query);
    return candidates2.find(
      (entry) => !entry.pinned && normalize(entry.label) === needle
    );
  }
  function typed(text, event, focused = true) {
    const state = store.get();
    if (!editable()) {
      return;
    }
    const input2 = inputElement();
    if (store.get().composingFrom === null) {
      emptyBeforeComposition = !store.get().query.trim();
    }
    const composing = composingInput(store, event, () => listView().query);
    if (!setQuery(text, {
      reason: "input-change",
      event,
      dirty: true,
      composing
    }) && input2 && input2.value !== store.get().query) {
      input2.value = store.get().query;
    }
    const selected = selection.values()[0];
    const searches = !!input2 && !!contentElement()?.contains(input2) && !element2("header")?.contains(input2);
    if (!state.multiple && !searches && text === "" && selected !== void 0 && setValue(null, { reason: "input-change", event })) {
      clearedValue = { value: selected };
    }
    if (!focused) {
      revertQuery("focus-out");
    } else if (!store.get().open) {
      if (options().autoHighlight && text) {
        pendingHighlight = "first";
      }
      show({ event, by: "keyboard", reason: "input-change" });
    }
    settleHighlight();
  }
  const keyboard = createComboboxKeyboard({
    store,
    listbox,
    selection,
    show,
    hide,
    choose,
    create: (event) => hooks.create?.(event),
    remove,
    itemLabelled,
    commitCustom,
    hasCreate: () => elements(context2, "create").length > 0,
    focusInput: () => {
      store.set({ focusInList: false });
      inputElement()?.focus({ preventScroll: true });
    },
    allowCustomValue: () => !!options().allowCustomValue,
    // Chips collapsed into an overflow part can't be reached.
    chips: () => elements(context2, "chip").flatMap(({ el }) => el.hidden ? [] : [el]),
    inputElement,
    highlightOnOpen: (target) => pendingHighlight = target
  });
  announceResults({
    store,
    query: filterQuery,
    count: () => listbox.count(),
    loading: () => store.get().status === "loading",
    shown: () => store.get().open,
    silent: () => elements(context2, "status").length > 0,
    empty: () => elements(context2, "empty").length > 0,
    announcement: () => options().announcement
  });
  const api = {
    id,
    ...kit,
    getValue: () => store.get().value,
    setValue: (value, { reason, event } = {}) => setValue(value, { reason, event }),
    clear: ({
      reason = "imperative",
      event
    } = {}) => {
      if (!editable()) {
        return false;
      }
      const selected = listOf(store.get().value).length > 0;
      if (selected && !setValue(selection.empty(), { reason, event })) {
        return false;
      }
      clearedValue = null;
      const emptied = setQuery("", {
        reason: reason === "clear-press" ? "clear-press" : "imperative",
        event
      });
      return selected || emptied;
    },
    getQuery: () => store.get().query,
    setQuery: (query, {
      reason = "imperative",
      event
    } = {}) => {
      const changed2 = setQuery(query, { reason, event, dirty: true });
      settleHighlight();
      return changed2;
    },
    getHighlighted: () => highlightedValue(listbox, store.get().highlighted),
    highlight: (value) => store.get().open && highlightFromCode(
      listbox,
      value === null ? null : toKey(value),
      store.get().highlighted
    ),
    focus: () => inputElement()?.focus(),
    // Internal. Used by slots and adapters.
    internal: {
      ...listControl.internal,
      context: context2,
      // Read by the agent bridge, which takes text that isn't an item only with it.
      allowCustomValue: () => !!options().allowCustomValue,
      hooks,
      // The icons of items, once an item icon part registers them.
      get icons() {
        return hooks.icons;
      },
      presentation,
      contentElement,
      touchPress,
      // Renders the items hidden once, so a value learns its label and icon from its item.
      prepare: () => store.get().prepared || store.set({ prepared: true }),
      popup,
      show,
      hide,
      choose,
      remove,
      setQuery,
      itemLabelled,
      session: () => session,
      highlightOnOpen: (target) => pendingHighlight = target,
      create: (event) => hooks.create?.(event),
      createShown: (state, props) => hooks.createShown?.(state, props) ?? false,
      maxReached,
      typed,
      onInput: (event) => typed(event.target.value, event),
      onCompositionEnd: (event) => {
        const text = event.target.value;
        if (text === store.get().query) {
          endComposition(context2, store, "query", text, event);
          settleHighlight();
        } else {
          typed(text, event);
        }
      },
      onInputKeyDown: keyboard.onInputKeyDown,
      onListKeyDown: keyboard.onListKeyDown,
      limit: () => store.get().multiple ? store.get().maxSelected : void 0,
      matchQuery: filterQuery,
      // The pointer highlights what it moves onto. Touch never does, since a finger scrolling past isn't choosing.
      hover(key, event) {
        if (event.pointerType === "touch" || !store.get().open || listbox.isItemDisabled(key)) {
          return;
        }
        if (store.get().highlighted !== key) {
          listbox.highlight(key, { event });
        }
      },
      chipsElement: () => element2("chips"),
      // The chips in the page, in order.
      chipElements: () => elements(context2, "chip").map(({ el }) => el),
      visibleChips: () => elements(context2, "chip").flatMap(({ el }) => el.hidden ? [] : [el]),
      setVisibleChips: (visibleChips) => store.get().visibleChips !== visibleChips && store.set({ visibleChips }),
      ownsElement,
      inputElement,
      controlElement: inputElement,
      anchorElement,
      filterQuery,
      labelOf: selection.labelOf,
      // Before the items mount, like on the server, the adapter finds the
      // value's labels among its children, and the input shows the label.
      learnLabels(find) {
        if (selection.learn(find)) {
          showArrivedLabel();
        }
      },
      // Where focus goes once the list opens: it stays in the input, unless a
      // screen reader's tap moved it into the list, to the selected item or the first.
      initialFocus() {
        const target = pendingHighlight;
        pendingHighlight = null;
        if (!store.get().focusInList) {
          const mode = options().autoHighlight;
          if (mode === "always" || mode === "selected" && autoTarget() !== void 0) {
            settleHighlight(false);
          } else if (target === "first" && options().autoHighlight && filterQuery()) {
            settleHighlight();
          } else if (target) {
            listbox.move(target);
          }
          return store.get().presentation === "sheet" ? inputElement() : void 0;
        }
        const list = listbox.entries().filter((entry) => !entry.pinned && !entry.disabled);
        const item = list.find((entry) => selection.isSelected(entry.key, entry.value)) ?? list[0];
        if (!item) {
          return contentElement();
        }
        listbox.highlight(item.key, { focus: false });
        return listbox.element(item.key) ?? contentElement();
      },
      itemProps: (key) => context2.props("item", key),
      contentProps: (key) => kit.internal.contentProps(key),
      reset() {
        if (keepsValueOnReset(options().value, options().defaultValue)) {
          return;
        }
        const initial = store.get().initial;
        setValue(initial, { reason: "reset" });
        const first = listOf(initial)[0];
        setQuery(
          store.get().multiple || first === void 0 ? "" : selection.labelOf(first),
          {
            reason: "reset"
          }
        );
      }
    }
  };
  function showArrivedLabel() {
    const { value, multiple, dirty, query } = store.get();
    const first = listOf(value)[0];
    if (multiple || dirty || first === void 0 || options().query !== void 0) {
      return;
    }
    const label = selection.labelOf(first);
    if (query === toKey(first) && label !== query) {
      store.set({ query: label });
    }
  }
  let highlighted = store.get().highlighted;
  store.subscribe(() => {
    if (store.get().highlighted === highlighted) {
      return;
    }
    highlighted = store.get().highlighted;
    if (!settling) {
      placed = null;
    }
  });
  let autoMode = options().autoHighlight;
  context2.onOptions((next2) => {
    if (next2.autoHighlight === autoMode) {
      return;
    }
    autoMode = next2.autoHighlight;
    queueMicrotask(() => {
      if (store.get().open) {
        settleHighlight(false);
      }
    });
  });
  let listed = {
    items: store.get().items,
    mounts: store.get().mounts,
    query: store.get().query
  };
  store.subscribe(() => {
    const { items, mounts, query } = store.get();
    if (items === listed.items && mounts === listed.mounts && query === listed.query) {
      return;
    }
    listed = { items, mounts, query };
    queueMicrotask(() => {
      if (store.get().open) {
        settleHighlight(false);
      }
    });
  });
  let previousValue = store.get().value;
  let previousLabels = store.get().labels;
  store.subscribe(() => {
    const { value, multiple, dirty, labels } = store.get();
    if (labels !== previousLabels) {
      previousLabels = labels;
      showArrivedLabel();
    }
    if (value === previousValue) {
      return;
    }
    previousValue = value;
    if (!store.get().prepared && needsList()) {
      store.set({ prepared: true });
    }
    const shown = shownQuery;
    shownQuery = null;
    if (shown && store.get().query === shown.to) {
      return reportQuery(shown);
    }
    if (multiple || dirty || committing) {
      return;
    }
    const first = listOf(value)[0];
    const label = first === void 0 ? "" : selection.labelOf(first);
    if (store.get().query === label) {
      return;
    }
    if (selection.isFilling() && options().query === void 0) {
      store.set({ query: label, dirty: false });
    } else {
      setQuery(label, { reason: "imperative" });
    }
  });
  return api;
}
var comboboxApi = comboboxApiBody;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/forms/field-root.js
var roots2 = /* @__PURE__ */ new WeakSet();
var closed = /* @__PURE__ */ new WeakMap();
var finders = /* @__PURE__ */ new WeakMap();
function fieldOf(el) {
  const slotted = el.closest('[data-slot="field"]');
  for (let node = el; node && node !== slotted; node = node.parentElement) {
    if (roots2.has(node)) {
      return node;
    }
    const holds2 = closed.get(node);
    if (holds2 && ![...holds2].some((lets) => lets(el))) {
      return null;
    }
  }
  return slotted;
}
function refind(el) {
  queueMicrotask(() => {
    const root = el.parentElement && fieldOf(el.parentElement);
    if (root) {
      finders.get(root)?.();
    }
  });
}
function closeToFields(el, lets = () => false) {
  const hold2 = (control) => lets(control);
  const holds2 = closed.get(el) ?? /* @__PURE__ */ new Set();
  closed.set(el, holds2.add(hold2));
  refind(el);
  return () => {
    holds2.delete(hold2);
    if (!holds2.size && closed.get(el) === holds2) {
      closed.delete(el);
    }
    refind(el);
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/lists/listbox-popup.js
init_events();
var inputState = (state) => ({
  open: state.open,
  disabled: isDisabled(state),
  readOnly: state.readOnly,
  required: state.required
});
var listId = (state, id) => `${id}-${state.listed ? "list" : "content"}`;
var unnamed = { "aria-labelledby": void 0, "aria-label": void 0 };
function listContentPart() {
  return {
    props: {
      side: "string",
      align: "string",
      sideOffset: "number",
      alignOffset: "number",
      collisionPadding: "number",
      arrowPadding: "number",
      container: "value",
      anchor: "string",
      keepMounted: "boolean"
    },
    connect: registerPopupElement,
    present: (state, { props }) => state.mounted || !!props.keepMounted || !!state.prepared,
    role: (state) => state.listed ? "presentation" : "listbox",
    roles: ["presentation", "listbox"],
    // Only while a screen reader moved real focus into the list. Otherwise the field's input takes them.
    keys: [...listStepKeys, "Home", "End", "Enter", " ", "typeahead"],
    attrs: (state, { id }) => ({
      ...popupContentAttrs(state, id),
      "aria-multiselectable": !state.listed && state.multiple ? "true" : void 0,
      ...state.listed ? unnamed : listName(state, id),
      "aria-busy": !state.listed && state.status === "loading" ? "true" : void 0,
      "data-presentation": state.presentation
    }),
    on: {
      ...pressKeepsFocus,
      keydown: (event, { api }) => api.internal.onListKeyDown(event)
    },
    bind(el, part) {
      const { internal } = part.api;
      const unbind = bindListContent(el, part.key, part.store, internal, {
        part,
        anchor: internal.anchorElement,
        // A sheet opens at half the screen at most, and grows for the keyboard.
        snapPoints: sheetSnapPoints
      });
      const unlisten2 = on(el, "pointerdown", internal.touchPress.start);
      return () => {
        unbind();
        unlisten2();
      };
    }
  };
}
function bindListContent(el, key, flags, internal, config) {
  const { aligned: aligned2 } = config;
  let active2 = true;
  afterBind(() => active2 && flags.set({ settled: true }));
  const unloading = internal.loadMore.bind(el);
  const unbind = internal.presentation.bind(el, {
    snapPoints: config.snapPoints,
    anchor: () => contentAnchor(
      el,
      internal.contentProps(key).anchor,
      () => aligned2?.() || config.anchor()
    ),
    position: () => {
      const props = internal.contentProps(key);
      const over = aligned2?.() ? { ...props, side: "bottom", align: "start", sideOffset: 0 } : props;
      return placementOptions(over, { align: "start" }, internal.arrowElement());
    },
    rendered: (listener) => onProps(config.part, listener),
    // Focus stays in the field, unless a screen reader's tap moved it into
    // the list. An arrow key that opened the list highlights now.
    initialFocus: internal.initialFocus,
    chosenFocus: internal.chosenFocus
  });
  return () => {
    active2 = false;
    unloading();
    unbind();
    flags.set({ settled: false });
  };
}
function leaveField(event, {
  api,
  store
}) {
  const { internal } = api;
  const inside = (target) => !!target && (internal.ownsElement(target) || !!internal.contentElement()?.contains(target));
  const leave2 = () => internal.hide({ reason: "focus-out", event });
  const next2 = event.relatedTarget;
  if (!store.get().open || inside(next2)) {
    return;
  }
  if (next2) {
    return leave2();
  }
  if (store.get().presentation === "sheet" || !document.hasFocus()) {
    return;
  }
  const held5 = internal.touchPress.hold(() => {
    if (store.get().open && !inside(document.activeElement)) {
      leave2();
    }
  });
  if (!held5) {
    leave2();
  }
}
function listPart() {
  return {
    role: "listbox",
    keys: {
      none: "The field's input handles them, or the content around the list once focus is in it."
    },
    attrs: (state, { id }) => ({
      id: `${id}-list`,
      "aria-multiselectable": state.multiple ? "true" : void 0,
      ...listName(state, id),
      "aria-busy": state.status === "loading" ? "true" : void 0
    }),
    bind: (el, { store }) => flagWhileBound(store, "listed")
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox-parts.js
init_events();
function itemState(state, key, props, api) {
  const selected = api.internal.selection.isSelected(key, props.value);
  const maxReached = !selected && api.internal.maxReached();
  return {
    highlighted: state.highlighted === key,
    selected,
    disabled: !!props.disabled || maxReached,
    maxReached
  };
}
var unreadByItems = {
  open: [],
  mounted: [],
  value: [],
  initial: [],
  trigger: [],
  query: [],
  dirty: [],
  composingFrom: [],
  status: [],
  listed: [],
  labeled: [],
  inlineInput: [],
  inputBesideTrigger: [],
  multiple: [],
  maxSelected: [],
  disabled: [],
  readOnly: [],
  required: [],
  name: [],
  form: [],
  formDisabled: [],
  items: [],
  pending: [],
  error: [],
  labels: [],
  icons: [],
  pageLocale: [],
  mounts: [],
  settled: [],
  presentation: [],
  prepared: [],
  groupLabels: [],
  fieldName: [],
  visibleChips: [],
  payload: [],
  titled: [],
  named: [],
  described: [],
  modal: []
};
function contentState(state, { api }) {
  return {
    open: state.open,
    presentation: state.presentation,
    multiple: state.multiple,
    status: state.status,
    items: api.internal.listbox.visibleData()?.list ?? noItems2
  };
}
function collapsed(state, api, value) {
  if (state.visibleChips === null) {
    return false;
  }
  return api.internal.selection.keys().indexOf(api.internal.keyOf(value)) >= state.visibleChips;
}
var overflowMemo = /* @__PURE__ */ new WeakMap();
var labelClicked = /* @__PURE__ */ new WeakSet();
function overflowState(state, api) {
  const all = api.internal.selection.labels();
  const labels = state.visibleChips === null ? [] : all.slice(state.visibleChips);
  const last = overflowMemo.get(api);
  if (last?.labels.length === labels.length && last.labels.every((label, index) => label === labels[index])) {
    return last;
  }
  const next2 = { count: labels.length, labels };
  overflowMemo.set(api, next2);
  return next2;
}
var listContent = /* @__PURE__ */ listContentPart();
var both = (one, other) => () => {
  one();
  other();
};
var comboboxSlots = (slot) => ({
  root: slot(rootPart({ focusOnSelfClick: false })),
  label: slot({
    attrs: (state, { id }) => ({
      id: `${id}-label`,
      for: `${id}-input`,
      ...formAttrs(state)
    }),
    // A label that isn't a native one for the input, like a custom element, focuses it all the same.
    press({ api, el }) {
      if (el instanceof HTMLLabelElement && el.control) {
        return;
      }
      api.focus();
    },
    bind: (el, { store }) => flagWhileBound(store, "labeled")
  }),
  input: slot({
    role: "combobox",
    focus: "native",
    // Escape closes the list through its layer, not here.
    keys: (state) => [
      ...listStepKeys,
      "Enter",
      "Tab",
      ...state.multiple ? ["Backspace", "ArrowLeft", "ArrowRight"] : []
    ],
    state: inputState,
    attrs: (state, { id }) => ({
      id: `${id}-input`,
      type: "text",
      value: state.query,
      autocomplete: "off",
      autocapitalize: "none",
      spellcheck: "false",
      "aria-autocomplete": "list",
      "aria-expanded": String(state.open),
      "aria-controls": state.mounted ? listId(state, id) : void 0,
      "aria-labelledby": state.labeled ? `${id}-label` : void 0,
      "aria-required": state.required ? "true" : void 0,
      readonly: state.readOnly ? "" : void 0,
      disabled: isDisabled(state) ? "" : void 0,
      ...openAttrs(state.open),
      ...formAttrs(state)
    }),
    live: live((state, { api }) => ({
      "aria-activedescendant": api.internal.activeDescendant(state)
    })),
    on: {
      input: (event, { api }) => api.internal.onInput(event),
      // Browsers differ on whether an `input` follows the end of a composition.
      compositionend: (event, { api }) => api.internal.onCompositionEnd(event),
      keydown: (event, { api }) => api.internal.onInputKeyDown(event),
      focusout: leaveField
    },
    press({ api, el, store }, event) {
      if (store.get().open || el && labelClicked.has(el)) {
        return;
      }
      api.internal.show({ event, by: openerOf(event), reason: "trigger-press" });
    },
    bind(el, { api, id, store }) {
      bindPageLocale(el, (pageLocale2) => store.set({ pageLocale: pageLocale2 }));
      const offFieldName = bindFieldName(el, store, id);
      queueMicrotask(() => api.internal.needsList() && api.internal.prepare());
      const input2 = el;
      let shown;
      const write = () => {
        const { query } = store.get();
        if (query === shown) {
          return;
        }
        shown = query;
        if (input2.value !== query) {
          input2.value = query;
        }
      };
      takeTypedText(
        input2,
        () => [store.get().query],
        () => api.internal.typed(input2.value, void 0, input2.matches(":focus"))
      );
      write();
      if (dev) {
        warnIfUnnamed(
          el,
          "The input has no accessible name. Add a ComboboxLabel, a Field label or an aria-label.",
          { component: "combobox", id }
        );
      }
      const off = store.subscribe(write);
      let bound = true;
      let inline = false;
      later(store, (draft) => {
        inline = bound && !el.closest('[data-slot="combobox-content"]');
        if (inline) {
          draft.inlineInput = true;
        }
        if (!bound) {
          return;
        }
        const authored = placeOf(el)?.parentElement ?? el;
        if (!authored.closest('[data-slot="combobox-content"]')) {
          draft.inputBesideTrigger = true;
        } else if (!authored.closest('[data-slot="combobox-header"]')) {
          draft.inputBesideTrigger = false;
        }
      });
      const offInline = () => {
        bound = false;
        later(store, (draft) => {
          if (inline) {
            draft.inlineInput = false;
          }
          if (!api.internal.inputElement()) {
            draft.inputBesideTrigger = false;
          }
        });
      };
      const offSheet = bindSheetInput(el, {
        store,
        presentation: api.internal.presentation,
        open: (event) => api.internal.show({ event, by: "touch", reason: "trigger-press" })
      });
      const offLabel = on(
        el.ownerDocument,
        "click",
        (event) => {
          const target = event.composedPath()[0];
          if (target !== el && target.closest?.("label")?.control === el) {
            labelClicked.add(el);
            setTimeout(() => labelClicked.delete(el));
          }
        },
        { capture: true }
      );
      return () => {
        off();
        offInline();
        offSheet();
        offLabel();
        offFieldName();
      };
    }
  }),
  // A field around the combobox doesn't reach into its popup: an input there searches the list.
  content: slot({
    ...listContent,
    state: contentState,
    connect: (el) => both(listContent.connect(el), closeToFields(el)),
    bind: (el, part) => both(
      listContent.bind(el, part),
      closeToFields(
        el,
        (control) => part.store.get().inputBesideTrigger && !!control.closest('[data-slot="combobox-header"]')
      )
    )
  }),
  // The full-screen element a list presented as a sheet sits in, and the
  // header at the top of the content that the input moves into while the
  // sheet is open. The adapters render both, inside the content's.
  viewport: slot({ present: (state) => state.presentation === "sheet" }),
  header: slot({
    present: (state) => state.presentation === "sheet" && state.open
  }),
  list: slot({
    ...listPart(),
    state: contentState
  }),
  item: slot({
    role: "option",
    focus: "active-descendant",
    props: {
      label: "string",
      keywords: "list",
      disabled: "boolean",
      index: "number",
      value: "key",
      // Internal: passed by renderers, from the group it's inside.
      group: { kind: "string", from: "group.id" }
    },
    selects: selects({
      highlighted: ({ key }) => [key],
      listing: ({ key }) => [key],
      ...unreadByItems
    }),
    state: (state, { key, props, api }) => itemState(state, key, props, api),
    attrs: (state, { id, key, props, api }) => {
      const { selected, disabled } = itemState(state, key, props, api);
      const shown = api.internal.listbox.matches(key, props);
      return {
        id: `${id}-option-${idPart(key)}`,
        // Real focus reaches items only after a screen reader's tap moved it into the list.
        tabindex: state.focusInList ? "-1" : void 0,
        "aria-selected": String(selected),
        "aria-disabled": disabled ? "true" : void 0,
        ...positionAttrs(props.index, api.internal.listbox),
        hidden: shown ? void 0 : "",
        "data-selected": selected ? "" : void 0,
        "data-disabled": disabled ? "" : void 0
      };
    },
    // Typing hides options without rendering them.
    direct: direct(["hidden"]),
    live: live((state, { key }) => ({
      "data-highlighted": state.highlighted === key ? "" : void 0
    })),
    on: {
      ...pressKeepsFocus,
      pointermove: (event, { api, key }) => api.internal.hover(key, event)
    },
    press: ({ api, key }, event) => api.internal.choose(key, event),
    bind(el, context2) {
      return bindItem(el, context2);
    }
  }),
  // The item's text, with what the input's text matched in `<mark>`.
  group: slot(optionGroupPart()),
  "group-label": slot(groupLabelPart()),
  separator: slot(optionSeparatorPart()),
  "form-input": slot(hiddenInputPart("form-input")),
  "value-input": slot(valueInputPart())
});
var comboboxSlot = (definition) => definition;
var comboboxTrigger = /* @__PURE__ */ (() => ({
  slots: {
    // A button that opens and closes the list. Out of the tab order beside an
    // input, since the input already does it, and in it when the input is in the popup.
    trigger: comboboxSlot({
      state: inputState,
      attrs: (state, { id }) => ({
        type: "button",
        tabindex: state.inlineInput ? "-1" : void 0,
        "aria-expanded": String(state.open),
        "aria-controls": state.mounted ? listId(state, id) : void 0,
        disabled: isDisabled(state) ? "" : void 0,
        ...openAttrs(state.open),
        ...formAttrs(state)
      }),
      on: {
        ...pressKeepsFocus,
        keydown(event, { api, store }) {
          if (store.get().open || event.key !== "ArrowDown" && event.key !== "ArrowUp") {
            return;
          }
          event.preventDefault();
          api.internal.highlightOnOpen(
            event.key === "ArrowUp" ? "last" : "first"
          );
          api.internal.show({ event, by: "keyboard" });
        }
      },
      // An input inside the popup binds only when it opens, so the trigger reads the page's language too.
      bind(el, { store }) {
        bindPageLocale(el, (pageLocale2) => store.set({ pageLocale: pageLocale2 }));
        let bound = true;
        let settled = false;
        let release4 = closeToFields(el);
        const sync = () => {
          if (!bound) {
            return;
          }
          if (store.get().inputBesideTrigger) {
            release4 ??= closeToFields(el);
          } else if (settled) {
            release4?.();
            release4 = void 0;
          }
        };
        afterBind(() => {
          settled = true;
          sync();
        });
        const off = store.subscribe(sync);
        return () => {
          bound = false;
          off();
          release4?.();
        };
      },
      press({ api, store }, event) {
        api.internal.inputElement()?.focus({ preventScroll: true });
        if (store.get().open) {
          return api.internal.hide({ reason: "trigger-press", event });
        }
        const by = openerOf(event);
        api.internal.show({ event, by, reason: "trigger-press" });
      }
    })
  }
}))();
var comboboxItemText = /* @__PURE__ */ (() => ({
  slots: {
    "item-text": comboboxSlot(
      itemTextPart()
    )
  }
}))();
var comboboxItemIndicator = /* @__PURE__ */ (() => ({
  slots: {
    "item-indicator": comboboxSlot(
      itemIndicatorPart()
    )
  }
}))();
var comboboxEmpty = /* @__PURE__ */ (() => ({
  slots: {
    empty: comboboxSlot(emptyPart())
  }
}))();
var comboboxStatus = /* @__PURE__ */ (() => ({
  slots: {
    status: comboboxSlot(statusPart())
  }
}))();
var comboboxClear = /* @__PURE__ */ (() => ({
  slots: {
    clear: comboboxSlot({
      props: { keepMounted: "boolean" },
      present: (state, { props }) => !!props.keepMounted || (listOf(state.value).length > 0 || state.query !== "") && !isLocked(state),
      state: (state) => ({ disabled: isLocked(state) }),
      attrs: (state) => ({
        type: "button",
        disabled: isDisabled(state) ? "" : void 0,
        "data-disabled": isLocked(state) ? "" : void 0
      }),
      on: pressKeepsFocus,
      press({ api }) {
        api.clear({ reason: "clear-press" });
        api.internal.inputElement()?.focus({ preventScroll: true });
      }
    })
  }
}))();
var comboboxArrow = /* @__PURE__ */ (() => ({
  slots: {
    arrow: comboboxSlot(
      arrowPart()
    )
  }
}))();
var comboboxSelectAll = /* @__PURE__ */ selectAllFeature({
  focus: "active-descendant"
});
var comboboxItemIcons = /* @__PURE__ */ (() => itemIconsFeature({
  component: "combobox",
  ...optionIcon,
  register: rememberIcon
}))();
var comboboxCreate = /* @__PURE__ */ (() => ({
  slots: {
    // An option that creates an item from the input's text.
    create: comboboxSlot({
      // `onCreate`'s Promise makes the option pending. `text` is internal: passed by renderers.
      props: { onCreate: "action", minLength: "number", text: "boolean" },
      present: (state, { api, props }) => api.internal.createShown(state, props),
      role: "option",
      focus: "active-descendant",
      state: (state) => ({
        query: state.query.trim(),
        highlighted: state.highlighted === CREATE,
        pending: state.pending,
        error: state.error
      }),
      attrs: (state, { id }) => ({
        id: `${id}-create`,
        "aria-selected": "false",
        "aria-disabled": state.pending ? "true" : void 0,
        "aria-busy": state.pending ? "true" : void 0,
        "data-pending": state.pending ? "" : void 0
      }),
      live: live((state) => ({
        "data-highlighted": state.highlighted === CREATE ? "" : void 0
      })),
      on: {
        ...pressKeepsFocus,
        pointermove(event, { api, store }) {
          if (event.pointerType === "touch" || store.get().highlighted === CREATE) {
            return;
          }
          api.internal.listbox.highlight(CREATE, { event });
        }
      },
      press: ({ api }, event) => api.internal.create(event),
      bind(el, { api, store, props }) {
        const unregister = api.internal.listbox.register(CREATE, el, () => ({
          value: CREATE,
          label: el.textContent ?? "",
          pinned: true
        }));
        if (!props.text) {
          return unregister;
        }
        const write = () => {
          const text = `Create \u201C${store.get().query.trim()}\u201D`;
          if (el.textContent !== text) {
            el.textContent = text;
          }
        };
        write();
        const unsubscribe = store.subscribe(write);
        return () => {
          unsubscribe();
          unregister();
        };
      }
    })
  },
  extend(api) {
    const {
      context: context2,
      store,
      options,
      listbox,
      hooks,
      hide,
      setQuery,
      itemLabelled,
      session
    } = api.internal;
    announcePending(context2, () => store.get().pending);
    const createProps = () => elements(context2, "create")[0]?.props ?? context2.props("create") ?? {};
    const createShown = (state, props = createProps()) => {
      const query = state.query.trim();
      if (isDisabled(state) || state.readOnly) {
        return false;
      }
      if (query.length < Math.max(1, props.minLength ?? 1)) {
        return false;
      }
      if (!state.multiple && !state.dirty) {
        return false;
      }
      return !itemLabelled(query, listbox.dataItems() ?? listbox.entries());
    };
    hooks.createShown = createShown;
    hooks.create = (event) => {
      const state = store.get();
      if (state.pending) {
        return;
      }
      const props = createProps();
      if (!createShown(state, props)) {
        return;
      }
      const started = session();
      const result = props.onCreate?.(state.query.trim());
      const done = () => {
        if (!store.get().multiple) {
          if (started === session()) {
            hide({ reason: "item-press", event });
          }
        } else if (!options().keepQuery && store.get().query === state.query) {
          setQuery("", { reason: "item-press", event });
        }
      };
      if (!isPromise(result)) {
        store.set({ error: void 0 });
        return done();
      }
      store.set({ pending: true, error: void 0 });
      result.then(
        () => {
          store.set({ pending: false });
          done();
        },
        (error) => store.set({ pending: false, error })
      );
    };
  }
}))();
var comboboxChips = /* @__PURE__ */ (() => ({
  slots: {
    // The selected values as chips, around the input. Pressing the empty space focuses the input.
    chips: comboboxSlot({
      role: "toolbar",
      keys: { none: "Each chip handles the arrows that move between chips." },
      // Named by the combobox's label, like the input the chips sit around.
      attrs: (state, { id }) => ({
        "aria-orientation": "horizontal",
        "aria-labelledby": state.labeled ? `${id}-label` : void 0,
        ...formAttrs(state)
      }),
      // The chips take the input's name, from a Field's label or the input's
      // own `aria-label`, unless the combobox's label or the author names them.
      bind(el, { api, store }) {
        let wrote;
        const ours = (name) => wrote?.name === name ? wrote.value : void 0;
        const write = () => {
          const reference = el.getAttribute("aria-labelledby") ?? void 0;
          if (store.get().labeled || reference !== ours("aria-labelledby")) {
            return;
          }
          const input2 = api.internal.inputElement();
          const fromField = input2?.getAttribute("aria-labelledby");
          const fromAuthor = input2?.getAttribute("aria-label");
          const next2 = (el.getAttribute("aria-label") ?? void 0) !== ours("aria-label") ? void 0 : fromField ? { name: "aria-labelledby", value: fromField } : fromAuthor ? { name: "aria-label", value: fromAuthor } : void 0;
          if (next2?.name === wrote?.name && next2?.value === wrote?.value) {
            return;
          }
          if (wrote && el.getAttribute(wrote.name) === wrote.value) {
            el.removeAttribute(wrote.name);
          }
          wrote = next2;
          if (next2) {
            el.setAttribute(next2.name, next2.value);
          }
        };
        write();
        const unsubscribe = store.subscribe(write);
        const observer = typeof MutationObserver === "undefined" ? void 0 : new MutationObserver(write);
        observer?.observe(el, {
          attributeFilter: ["aria-labelledby", "aria-label"],
          childList: true,
          subtree: true
        });
        return () => {
          unsubscribe();
          observer?.disconnect();
        };
      },
      on: {
        pointerdown(event, { api, el }) {
          if (event.target !== el) {
            return;
          }
          event.preventDefault();
          api.internal.inputElement()?.focus();
        }
      }
    }),
    chip: comboboxSlot({
      // A group named by its value's label alone, around its remove button.
      // Delete or Backspace removes it.
      role: "group",
      props: { value: "string" },
      state: (state, { props, api }) => ({
        value: props.value,
        label: api.internal.selection.labelOf(props.value),
        disabled: isLocked(state)
      }),
      attrs: (state, { props, api }) => ({
        // Collapsed into the overflow part, past the chips that fit.
        hidden: collapsed(state, api, props.value) ? "" : void 0,
        "aria-label": api.internal.selection.labelOf(props.value) || void 0,
        tabindex: "-1",
        "aria-disabled": isDisabled(state) ? "true" : void 0,
        "data-disabled": isLocked(state) ? "" : void 0,
        "data-value": api.internal.keyOf(props.value)
      }),
      on: {
        keydown(event, { api, el, props }) {
          const list = api.internal.visibleChips();
          const index = list.indexOf(el);
          const input2 = api.internal.inputElement();
          switch (event.key) {
            case "ArrowLeft":
            case "ArrowRight": {
              event.preventDefault();
              const previous = event.key === "ArrowLeft" !== isRTL(el);
              const next2 = list[index + (previous ? -1 : 1)];
              if (next2) {
                next2.focus();
              } else if (!previous) {
                input2?.focus();
              }
              return;
            }
            case "Backspace":
            case "Delete": {
              event.preventDefault();
              const neighbour = list[index - 1] ?? list[index + 1];
              api.internal.remove(props.value, event);
              (neighbour ?? input2)?.focus();
              return;
            }
            case "Escape":
              event.preventDefault();
              input2?.focus();
              return;
          }
        }
      }
    }),
    "chip-remove": comboboxSlot({
      // Removes the chip it's inside.
      props: { value: { kind: "string", from: "chip" } },
      state: (state) => ({ disabled: isLocked(state) }),
      attrs: (state) => ({
        type: "button",
        tabindex: "-1",
        disabled: isDisabled(state) ? "" : void 0,
        "data-disabled": isLocked(state) ? "" : void 0
      }),
      on: pressKeepsFocus,
      press({ api, props }, event) {
        api.internal.remove(props.value, event);
        api.internal.inputElement()?.focus({ preventScroll: true });
      }
    }),
    // How many chips don't fit, once some collapse: "+2 more". It's always in
    // the page, hidden while every chip fits, so its width is known.
    "chips-overflow": comboboxSlot({
      // Internal: passed by renderers.
      props: { text: "boolean" },
      state: (state, { api }) => overflowState(state, api),
      attrs: (state) => ({
        hidden: state.visibleChips === null ? "" : void 0
      }),
      bind(el, { api, store, props }) {
        let unbind = () => {
        };
        let active2 = true;
        queueMicrotask(() => {
          const container = api.internal.chipsElement();
          if (!active2 || !container) {
            return;
          }
          unbind = bindChipsOverflow(container, {
            chips: () => api.internal.chipElements(),
            overflow: el,
            input: api.internal.inputElement,
            report: api.internal.setVisibleChips,
            subscribe: store.subscribe
          });
        });
        const write = () => {
          const text = `+${overflowState(store.get(), api).count} more`;
          if (el.textContent !== text) {
            el.textContent = text;
          }
        };
        if (props.text) {
          write();
        }
        const unsubscribe = props.text ? store.subscribe(write) : void 0;
        return () => {
          active2 = false;
          unsubscribe?.();
          unbind();
          api.internal.setVisibleChips(null);
        };
      }
    })
  }
}))();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/combobox/combobox.js
var comboboxPrimitive = /* @__PURE__ */ definePrimitive({
  name: "combobox",
  options: {
    container: "value",
    value: "string",
    defaultValue: "string",
    onValueChange: "callback",
    query: "string",
    defaultQuery: "string",
    onQueryChange: "callback",
    open: "boolean",
    defaultOpen: "boolean",
    onOpenChange: "callback",
    onOpenChangeComplete: "callback",
    multiple: "boolean",
    maxSelected: "number",
    pendingAnnouncement: "string",
    items: "value",
    emptyItems: "value",
    filter: filterAttribute(["contains", "startsWith"], "contains"),
    itemToValue: "value",
    itemToLabel: "value",
    isItemEqualToValue: "value",
    autoHighlight: (attribute) => attribute === null ? void 0 : attribute === "always" || attribute === "selected" ? attribute : attribute !== "false",
    keepQuery: "boolean",
    allowCustomValue: "boolean",
    status: "string",
    onHighlight: "callback",
    onLoadMore: "callback",
    announcement: "value",
    loop: "boolean",
    modal: pointerModalAttribute,
    presentation: "string",
    disabled: "boolean",
    readOnly: "boolean",
    required: "boolean",
    name: "string",
    form: "string",
    controller: "value",
    dismissible: "boolean",
    onDismissAttempt: "callback"
  },
  state: initialComboboxState,
  live: ["highlighted", "labels"],
  controlled: ["open", "value", "query"],
  sync: syncComboboxState,
  api: comboboxApi,
  // An arrow function, so TypeScript infers the slot names before it checks the parts.
  slots: (slot) => comboboxSlots(slot),
  agent: {
    actions: ["setOpen", "setValue", "clear", "setQuery"],
    closed: true
  }
});
var combobox = comboboxPrimitive;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/platform/button.js
function buttonElement(el) {
  if (el.tagName === "BUTTON") {
    return "button";
  }
  if (el.matches("a[href], [role=link]")) {
    return "link";
  }
  return "other";
}
function bindButtonElement(el, { links = false } = {}) {
  const element2 = buttonElement(el);
  if (element2 === "button" || isField(el) || element2 === "link" && !links) {
    return;
  }
  if (!el.hasAttribute("role")) {
    el.setAttribute("role", "button");
  }
  if (element2 === "other" && !el.hasAttribute("tabindex") && (el.tabIndex < 0 || el.localName === "a")) {
    el.setAttribute("tabindex", "0");
  }
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/shortcuts/create-shortcuts.js
init_env();
init_events();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/shortcuts/shortcut-order.js
function shortcutOrder(layer, find, persistent2 = () => false, inPopup = () => false) {
  if (!layer) {
    return 0;
  }
  const el = typeof layer === "function" ? layer() : layer;
  if (!el || !el.isConnected) {
    return null;
  }
  if (persistent2(el)) {
    return Infinity;
  }
  const open = find(el);
  if (open) {
    return open.order ?? 0;
  }
  return inPopup(el) ? null : 0;
}
function isShortcutAllowed(order, blocking) {
  if (order === null) {
    return false;
  }
  return blocking === void 0 || order >= blocking;
}
function isTypingIn(target) {
  if (!target || !target.tagName) {
    return false;
  }
  const el = target;
  if (el.isContentEditable) {
    return true;
  }
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") {
    return true;
  }
  if (el.tagName !== "INPUT") {
    return false;
  }
  const type = el.type;
  return !/^(button|checkbox|radio|submit|reset|range|color|file|image)$/.test(
    type
  );
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/shortcuts/create-shortcuts.js
var claimants = /* @__PURE__ */ new WeakMap();
var documentOf2 = (layer) => (typeof layer === "function" ? layer() : layer)?.ownerDocument ?? document;
var keysOf = (entry) => (typeof entry.keys === "function" ? entry.keys() : entry.keys) || void 0;
function normalize2(keys) {
  return ariaKeyshortcuts(keys, true).split(" ").map((one) => one.split("+").sort().join("+"));
}
function createShortcuts() {
  const entries = [];
  const scopes = /* @__PURE__ */ new Set();
  let next2 = 0;
  const listening = /* @__PURE__ */ new Map();
  function topBlocking() {
    return activeLayers().filter((layer) => layer.blocking).at(-1)?.order;
  }
  function runnable(entry, blocking) {
    const { scope, when, layer } = entry.options;
    if (scope !== void 0 && !scopes.has(scope)) {
      return null;
    }
    if (when && !when()) {
      return null;
    }
    const order = shortcutOrder(
      layer,
      findLayer,
      inPersistentLayer,
      inPopupElement
    );
    return isShortcutAllowed(order, blocking) ? order : null;
  }
  function shortcutFor(event) {
    if (event.defaultPrevented || isComposing(event)) {
      return void 0;
    }
    let context2;
    let best;
    const apple2 = isApple();
    const target = event.target;
    const from = target?.ownerDocument ?? target;
    for (const entry of entries) {
      if (from && entry.doc && entry.doc !== from) {
        continue;
      }
      const keys = keysOf(entry);
      const matched = keys && matchedShortcut(event, keys, apple2);
      if (!matched) {
        continue;
      }
      context2 ??= {
        typing: isTypingIn(event.composedPath()[0]),
        blocking: topBlocking()
      };
      const allow = entry.options.allowInInput ?? "modifier";
      if (context2.typing && !(allow === "modifier" ? hasCommandModifier(matched) : allow)) {
        continue;
      }
      const order = runnable(entry, context2.blocking);
      if (order === null) {
        continue;
      }
      if (!best || order > best.order || order === best.order && entry.id > best.entry.id) {
        best = { entry, order };
      }
    }
    if (!best || event.repeat && !best.entry.options.repeat || event.key === "Escape" && escapesLayerAbove(best.order, best.entry.doc)) {
      return void 0;
    }
    return best.entry;
  }
  function onKeydown(event) {
    const entry = shortcutFor(event);
    if (entry) {
      event.preventDefault();
      entry.handler(event);
    }
  }
  const shortcuts2 = {
    /**
     * Registers a shortcut, like `register("mod+k", openSearch)`. Keys are
     * `+`-separated: `mod` is Command on Apple platforms and Control elsewhere.
     * Returns a function that unregisters it.
     */
    register(keys, handler, options = {}) {
      const taken = dev && typeof keys === "string" && !options.when ? normalize2(keys).find(
        (key) => entries.some(
          (entry2) => typeof entry2.keys === "string" && normalize2(entry2.keys).includes(key) && entry2.options.scope === options.scope && entry2.options.layer === options.layer && !entry2.options.when
        )
      ) : void 0;
      if (dev && taken) {
        warn(
          `The shortcut "${keys}" is registered twice in the same scope. The newest one wins.`
        );
      }
      const doc = isBrowser ? documentOf2(options.layer) : void 0;
      const entry = { keys, handler, options, id: next2++, doc };
      entries.push(entry);
      if (doc && !listening.has(doc)) {
        listening.set(doc, on(doc, "keydown", onKeydown));
      }
      return () => {
        const index = entries.indexOf(entry);
        if (index !== -1) {
          entries.splice(index, 1);
        }
        if (doc && !entries.some((other) => other.doc === doc)) {
          listening.get(doc)?.();
          listening.delete(doc);
        }
      };
    },
    /** The shortcuts that would run now, oldest first, formatted for this platform. For a help screen. */
    list() {
      const blocking = isBrowser ? topBlocking() : void 0;
      const apple2 = isApple();
      return entries.filter(
        (entry) => !!keysOf(entry) && runnable(entry, blocking) !== null
      ).map((entry) => ({
        keys: keysOf(entry),
        hint: formatShortcut(keysOf(entry), apple2),
        ariaKeyshortcuts: ariaKeyshortcuts(keysOf(entry), apple2),
        description: entry.options.description,
        scope: entry.options.scope
      }));
    },
    /** Turns a named scope on or off. Shortcuts registered with that `scope` run only while it's on. */
    setScope(name, active2) {
      if (active2) {
        scopes.add(name);
      } else {
        scopes.delete(name);
      }
    },
    /** Whether a named scope is on. */
    isScopeActive: (name) => scopes.has(name),
    /** Unregisters every shortcut and stops listening. */
    destroy() {
      entries.length = 0;
      scopes.clear();
      listening.forEach((stop) => stop());
      listening.clear();
    }
  };
  claimants.set(shortcuts2, (event) => !!shortcutFor(event));
  return shortcuts2;
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/shortcuts/shortcuts.js
var shortcuts = globalThis[/* @__PURE__ */ Symbol.for("ui-sdk.shortcuts@1")] ??= createShortcuts();
if (dev) {
  exposeShortcuts(() => shortcuts.list());
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/shortcuts/shortcut-slot.js
function shortcutText(shortcut, apple2) {
  return shortcut ? formatShortcut(shortcut, apple2) : "";
}
function adoptPlatform(store) {
  queueMicrotask(
    () => store.get().apple !== isApple() && store.set({ apple: isApple() })
  );
}
function bindPartShortcut(keys, handler, options, onProps2, store) {
  let current;
  let off;
  const update = () => {
    const next2 = keys() || void 0;
    if (next2 === current) {
      return;
    }
    off?.();
    current = next2;
    if (next2) {
      if (store) {
        adoptPlatform(store);
      }
      off = shortcuts.register(next2, handler, options);
    } else {
      off = void 0;
    }
  };
  update();
  const unwatch = onProps2(update);
  return () => {
    unwatch();
    off?.();
  };
}
function shortcutOf(context2, slot, el, { beside = false } = {}) {
  const parts = "parts" in context2 ? context2 : { parts: () => partsOf(context2) };
  const owner2 = elements(parts, slot).find(
    (entry) => entry.el.contains(el) || beside && !!el.parentElement?.contains(entry.el)
  );
  return owner2?.props?.shortcut;
}
function shortcutSlot(slot, inherited) {
  return slot({
    props: { shortcut: "string" },
    state: (state, part) => ({
      text: shortcutText(part.props.shortcut ?? inherited(state), state.apple)
    }),
    attrs: () => ({ "aria-hidden": "true", translate: "no" }),
    asleep(el, part) {
      const { store, props } = part;
      adoptPlatform(store);
      if (el.childNodes.length) {
        return;
      }
      const write = () => {
        const state = store.get();
        el.textContent = shortcutText(
          props.shortcut ?? inherited(state, el, part),
          state.apple
        );
      };
      write();
      const off = store.subscribe(write);
      return () => {
        off();
        el.textContent = "";
      };
    }
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/popups/popup-slots.js
function triggerKeydown(internal, event) {
  if (internal.focus?.keydown(event)) {
    return;
  }
  internal.popup.triggerKeydown(event);
}
function bindPopupContent(el, internal, key, part) {
  const {
    preset,
    control,
    contentProps,
    triggerElement,
    element: element2,
    popup,
    press: press2,
    rules: rules2,
    presentation
  } = internal;
  const { placement: placement2 } = preset;
  preset.resetStyles?.bind(el);
  const inline = !!contentProps(key).inline;
  return (presentation ?? popup).bind(el, {
    inline,
    // What it's placed against: a controller's anchor, the content's, or the trigger.
    anchor: () => control.anchor() ?? placement2?.anchor(el, contentProps().anchor, triggerElement),
    // Props are read on every check, so a new side applies while open.
    position: placement2 && !inline ? () => placement2.options(
      contentProps(key),
      { side: preset.side, align: "center" },
      element2("arrow")
    ) : void 0,
    rendered: part && ((listener) => onProps(part, listener)),
    // Where focus goes once the popup and its children have bound. Hover content takes none.
    initialFocus: press2 && (() => press2.initialFocus(
      popup.element(),
      contentProps().initialFocus,
      rules2?.preferredFocus
    )),
    chosenFocus: press2 && (() => (contentProps().initialFocus ?? "auto") !== "auto"),
    backdrop: () => element2("backdrop"),
    ...rules2?.bind?.(el, part)
  });
}
function bindTrigger(store, key, next2) {
  if (store.get().trigger === null) {
    store.set({ trigger: key });
  }
  return () => {
    if (store.get().trigger === key && !store.get().open) {
      store.set({ trigger: next2?.(key) ?? null });
    }
  };
}
function popupTrigger(slot) {
  return slot({
    props: {
      id: "id",
      disabled: "boolean",
      focusableWhenDisabled: "boolean",
      payload: "value"
    },
    state: (state, { key, props }) => ({
      open: state.open && (state.trigger === null || state.trigger === key),
      disabled: !!props.disabled
    }),
    // What the trigger says it opens comes from the feature that opens it: a
    // press's button, or a hover's link that a tooltip describes.
    attrs: (state, { id, key, props, api }) => {
      const { press: press2, focus, role } = api.internal;
      return (press2 ?? focus)?.triggerAttrs(state, id, key, props, role) ?? {};
    },
    on: {
      pointerenter: (event, { api, key, props }) => !props.disabled && api.internal.hover?.enter(event, key, props.payload),
      pointerleave: (event, { api }) => api.internal.hover?.leave(event),
      focusin: (event, { api, key, props }) => !props.disabled && api.internal.focus?.enter(key, props.payload, event),
      focusout: (event, { api }) => api.internal.focus?.leave(event),
      keydown: (event, { api }) => triggerKeydown(api.internal, event)
    },
    press: ({ api, key, props }, event) => api.internal.press?.press(key, props, event),
    bind(el, { api, key, id, store }) {
      if (dev) {
        checkName(el, "The trigger", { component: api.internal.label, id });
      }
      if (api.internal.press) {
        bindButtonElement(el);
      }
      const unbind = bindTrigger(store, key, api.internal.nextTrigger);
      if (store.get().trigger === key && !el.hasAttribute("id")) {
        el.id = `${id}-trigger`;
      }
      return unbind;
    }
  });
}
function popupTitle(slot) {
  return slot({
    attrs: (state, { id }) => ({ id: `${id}-title` }),
    bind: (el, { store }) => flagWhileBound(store, "titled", { now: true })
  });
}
function popupDescription(slot) {
  return slot({
    attrs: (state, { id }) => ({ id: `${id}-description` }),
    bind: (el, { store }) => flagWhileBound(store, "described", { now: true })
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/forms/form-internals.js
var callbacksOf = /* @__PURE__ */ new WeakMap();
var customMessages = /* @__PURE__ */ new WeakMap();
function formCallback(el, type, ...args) {
  if (type === "customValidity") {
    customMessages.set(el, args[0]);
  }
  const callback = callbacksOf.get(el)?.[type];
  callback?.(...args);
  return !!callback;
}
function bindElementInternals(el, internals, options) {
  let reported = "";
  const sync = () => {
    const value = options.value();
    if (value instanceof FormData) {
      internals.setFormValue(value, options.state());
    } else if (Array.isArray(value)) {
      const data = new FormData();
      const name = options.name?.();
      if (name) {
        for (const item of value) {
          data.append(name, item);
        }
      }
      internals.setFormValue(data, options.state());
    } else {
      internals.setFormValue(value, options.state());
    }
    const missing = options.valueMissing();
    const custom = customMessages.get(el);
    const invalid = options.invalid?.();
    if (custom) {
      internals.setValidity(
        { customError: true },
        custom,
        options.anchor?.() ?? el
      );
    } else if (invalid) {
      internals.setValidity(
        invalid.flags,
        invalid.message,
        invalid.anchor ?? options.anchor?.() ?? el
      );
    } else if (missing) {
      internals.setValidity(
        { valueMissing: true },
        options.message(),
        options.anchor?.() ?? el
      );
    } else {
      internals.setValidity({});
    }
    if ((invalid?.message ?? "") === reported) {
      return;
    }
    reported = invalid?.message ?? "";
    validityChanged(el);
  };
  sync();
  const unsubscribe = options.subscribe(sync);
  const unfocus = options.focus ? focusWith(el, options.focus) : () => {
  };
  if (fieldsetDisabled(el)) {
    options.disabled(true);
  }
  callbacksOf.set(el, {
    reset: () => {
      options.reset();
      sync();
    },
    disabled: (disabled) => options.disabled(disabled),
    restore: (state) => {
      if (typeof state === "string") {
        options.restore(state);
      }
    },
    customValidity: sync
  });
  const unlabel = labelledBy(el, () => labelsOf(el));
  const onInvalid = () => {
    if (options.focus) {
      claimInvalidFocus(el, internals.form);
    }
  };
  el.addEventListener("invalid", onInvalid);
  return () => {
    el.removeEventListener("invalid", onInvalid);
    unsubscribe();
    unlabel();
    callbacksOf.delete(el);
    unfocus();
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/kernel/render-attrs.js
var stateSets = [
  ["data-open", "data-closed"],
  ["data-checked", "data-unchecked", "data-indeterminate"]
];
function dropOtherHalf(el, attrs2, channel, channels2) {
  let others;
  for (const names4 of stateSets) {
    const named2 = names4.filter((name) => name in attrs2);
    if (named2.length < 2 || named2.every((name) => attrs2[name] === void 0)) {
      continue;
    }
    for (const name of named2) {
      if (attrs2[name] !== void 0 || !el.hasAttribute(name)) {
        continue;
      }
      others ??= Object.values(channels2 ?? {});
      if (!others.some((written) => written.has(name))) {
        keepFound(el, channel, name, el.getAttribute(name));
        el.removeAttribute(name);
      }
    }
  }
}
function applyRenderAttrs(el, attrs2, channel = "render") {
  writeAttrs(el, attrs2, channel, false, dropOtherHalf);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/renderer.js
init_style();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/action.js
function waitList() {
  const waiting = [];
  let dispatching = true;
  const waitUntil = (promise) => {
    if (!dispatching) {
      throw new DOMException(
        "waitUntil() can only be called while the event dispatches.",
        "InvalidStateError"
      );
    }
    waiting.push(promise);
  };
  const done = () => {
    dispatching = false;
    return waiting;
  };
  return { waitUntil, done };
}
var actionOf = (el) => (_event, details) => {
  const { waitUntil, done } = waitList();
  const proceed = el.dispatchEvent(
    new CustomEvent("action", {
      cancelable: true,
      composed: true,
      detail: { ...details, waitUntil }
    })
  );
  const waiting = done();
  if (!proceed) {
    return canceledAction;
  }
  return waiting.length ? Promise.all(waiting) : void 0;
};

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/define-element.js
var autoIds = /* @__PURE__ */ new WeakMap();
var count = 0;
var claimed = /* @__PURE__ */ new Set();
function claimTag(tagName) {
  if (typeof customElements === "undefined" || claimed.has(tagName)) {
    return false;
  }
  if (customElements.get(tagName)) {
    warn(
      `<${tagName}> is already defined by another library or another copy of ui-sdk. This one is skipped.`
    );
    return false;
  }
  claimed.add(tagName);
  return true;
}
function autoId(el) {
  if (!autoIds.has(el)) {
    autoIds.set(el, `auto-${++count}`);
  }
  return autoIds.get(el);
}
var inDragPreview = (el) => !!el.closest("[data-drag-preview]");
function wrappedButton(el) {
  return el.querySelector(
    ":scope > button, :scope > a, :scope > ui-button > button, :scope > ui-button > a"
  ) ?? el.firstElementChild;
}
var wrappedChild = (selector) => (el) => el.querySelector(`:scope > ${selector}`) ?? el.firstElementChild;
var deepTargets = /* @__PURE__ */ new WeakSet();
function boundElement(el, target) {
  if (target) {
    return target(el);
  }
  return el.hasAttribute("as-child") ? el.firstElementChild : el;
}
var rekeyed = (previous, next2) => previous.id !== next2.id || previous.value !== next2.value;
var kebab = (name) => name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
var semantics = ["role", "aria-disabled"];
function parseAttribute(type, value) {
  if (value === null) {
    return void 0;
  }
  if (typeof type === "function") {
    return type(value);
  }
  if (type === "boolean") {
    return value !== "false";
  }
  if (type === "number") {
    const number = Number(value);
    return value.trim() === "" || Number.isNaN(number) ? void 0 : number;
  }
  if (type === "list") {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return value;
}
var presence = /* @__PURE__ */ new Set(["disabled", "required"]);
function compileSchema(schema) {
  return Object.entries(schema).map(
    ([name, type]) => [
      name,
      kebab(name),
      type,
      type === "boolean" && presence.has(name)
    ]
  );
}
function readCompiledAttribute(el, attr, type, isPresence) {
  const value = el.getAttribute(attr);
  if (isPresence) {
    return value === null ? void 0 : true;
  }
  return parseAttribute(type, value);
}
var held4 = /* @__PURE__ */ new WeakMap();
function readAttribute(el, name, type) {
  const own = held4.get(el);
  if (own && name in own) {
    return own[name];
  }
  return readCompiledAttribute(
    el,
    kebab(name),
    type,
    type === "boolean" && presence.has(name)
  );
}
function readAttributes(el, entries) {
  const result = {};
  const own = held4.get(el);
  if (!entries.length || !own && !el.hasAttributes()) {
    return result;
  }
  for (const [name, attr, type, isPresence] of entries) {
    const value = own && name in own ? own[name] : readCompiledAttribute(el, attr, type, isPresence);
    if (value !== void 0) {
      result[name] = value;
    }
  }
  return result;
}
var defaultOn = (el, value) => typeof value === "function" ? value(el) : value;
function reflectAttributes(proto, schema, defaults2 = {}, inherited = []) {
  for (const [name, type] of Object.entries(schema)) {
    if (name in proto) {
      continue;
    }
    const attribute = kebab(name);
    Object.defineProperty(proto, name, {
      configurable: true,
      get() {
        return readAttribute(this, name, type) ?? defaultOn(this, defaults2[name]) ?? (type === "boolean" ? false : void 0);
      },
      set(value) {
        const own = held4.get(this);
        const before = this.getAttribute(attribute);
        if (typeof type === "function" && typeof value === "object" && value !== null) {
          held4.set(this, { ...own, [name]: value });
          if (before === null) {
            changed(this, attribute);
          } else {
            this.removeAttribute(attribute);
          }
          return;
        }
        const dropped = !!own && name in own;
        if (dropped) {
          delete own[name];
        }
        const removes = value === false && type === "boolean" && !inherited.includes(name) && !defaultOn(this, defaults2[name]);
        if (value == null || removes) {
          this.removeAttribute(attribute);
        } else {
          this.setAttribute(
            attribute,
            value === true ? "" : Array.isArray(value) ? value.join(",") : String(value)
          );
        }
        if (dropped && this.getAttribute(attribute) === before) {
          changed(this, attribute);
        }
      }
    });
  }
}
var changed = (el, attribute) => el.attributeChangedCallback?.(attribute, null, null);
function upgradeProperties(el, names4) {
  for (const name of names4) {
    if (!Object.prototype.hasOwnProperty.call(el, name)) {
      continue;
    }
    const value = el[name];
    delete el[name];
    el[name] = value;
  }
}
var quiet = /* @__PURE__ */ new Set();
function restoreQuietly(el, state, mode) {
  quiet.add(el);
  try {
    return formCallback(el, "restore", state, mode);
  } finally {
    quiet.delete(el);
  }
}
var pendingRestores = /* @__PURE__ */ new Map();
function wroteFromScript(el) {
  for (const waiting of pendingRestores.keys()) {
    if (waiting.contains(el)) {
      pendingRestores.delete(waiting);
    }
  }
}
function restoreOnceBound(el, state, mode) {
  const token = {};
  pendingRestores.set(el, token);
  queueMicrotask(() => {
    if (pendingRestores.get(el) !== token) {
      return;
    }
    pendingRestores.delete(el);
    restoreQuietly(el, state, mode);
  });
}
function quietNow(el) {
  const owner2 = partOwners.get(el);
  if (quiet.has(el) || !!owner2 && quiet.has(owner2)) {
    return true;
  }
  for (const inside of quiet) {
    if (el.contains(inside)) {
      return true;
    }
  }
  return false;
}
function detailsOnly(value, details) {
  return details === void 0 && !!value && typeof value === "object" && "reason" in value && !(typeof Event !== "undefined" && value instanceof Event);
}
var emptyList = [];
var emptyNames = {};
function withEvents(el, target, silent = emptyList, actions = emptyList, names4 = emptyNames) {
  let handlers2;
  return new Proxy(target, {
    get(target2, key) {
      if (key in target2 || typeof key !== "string" || !/^on[A-Z]/.test(key)) {
        return target2[key];
      }
      if (silent.length && silent.includes(key)) {
        return void 0;
      }
      if (handlers2 && key in handlers2) {
        return handlers2[key];
      }
      const eventName = names4[key] ?? key.slice(2).toLowerCase();
      const complete = key.endsWith("ChangeComplete");
      const isAction = actions.length > 0 && actions.includes(key);
      const handler = (value, details) => {
        if (quietNow(el) && !complete) {
          return;
        }
        const only = detailsOnly(value, details);
        const { cancel, canceled, ...rest } = (only ? value : details) ?? {};
        const detail = only ? rest : { ...rest, value };
        const wait = isAction ? waitList() : void 0;
        if (wait) {
          detail.waitUntil = wait.waitUntil;
        }
        const event = new CustomEvent(eventName, {
          detail,
          bubbles: false,
          // Only a change with details or an event to cancel is cancelable.
          cancelable: typeof cancel === "function" || typeof value?.preventDefault === "function",
          composed: true
        });
        const proceed = el.dispatchEvent(event);
        const waiting = wait?.done() ?? [];
        if (!proceed) {
          if (typeof cancel === "function") {
            cancel();
          } else if (value && typeof value.preventDefault === "function") {
            ;
            value.preventDefault();
          }
        }
        return waiting.length > 1 ? Promise.all(waiting).then((values) => values.at(-1)) : waiting[0];
      };
      (handlers2 ??= {})[key] = handler;
      return handler;
    }
  });
}
var instances = /* @__PURE__ */ new WeakMap();
function instanceOf(el) {
  return el ? instances.get(el) : void 0;
}
var reads = /^(?:get|is|can)[A-Z]|^focus$/;
function controllerView(el, api, methods) {
  const view2 = {};
  for (const name of methods) {
    const method = api[name];
    if (typeof method === "function") {
      view2[name] = (...args) => {
        if (!reads.test(name)) {
          wroteFromScript(el);
        }
        return method.apply(api, args);
      };
    }
  }
  return Object.freeze(view2);
}
var display = /* @__PURE__ */ new Map();
var aligned = /* @__PURE__ */ new Set();
var styleId;
function documentStyle() {
  if (styleId) {
    return styleId;
  }
  const copies = globalThis;
  const key = /* @__PURE__ */ Symbol.for("ui-sdk.web-styles@1");
  copies[key] = (copies[key] ?? 0) + 1;
  return styleId = `ui-sdk-web-${copies[key]}`;
}
var css = "";
var rulesVersion = 0;
var constructed = /* @__PURE__ */ new WeakMap();
function setDisplay(selector, value, align = false) {
  if (align) {
    aligned.add(selector);
  }
  if (!value && !align) {
    return;
  }
  if (value) {
    display.set(selector, value);
  }
  css = rules();
  writeStyle(document, documentStyle(), css);
  rulesVersion++;
}
function rules() {
  return [
    "@layer ui-sdk {",
    // Parts that aren't shown stay hidden whatever display a class gives them.
    '  :where([data-slot][hidden]:not([hidden="until-found"])) { display: none !important }',
    // Content hidden until found is only hidden inside a box, so those keep theirs.
    ...[...display].map(
      ([selector, value]) => `  :where(${selector}:not([hidden]), ${selector}[hidden="until-found"]) { display: ${value} }`
    ),
    ...[...aligned].map(
      (tag) => `  :where(${tag}[align]) { text-align: inherit }`
    ),
    // A part with as-child hands its role to its child, so it has no box of its own.
    "  :where([as-child]) { display: contents }",
    "}"
  ].join("\n");
}
function adoptStyles(el) {
  const root = el.getRootNode();
  if (!isShadowRoot(root)) {
    return copyStyles(el.ownerDocument);
  }
  const shared2 = sharedSheet(root.ownerDocument);
  if (!shared2 || root.adoptedStyleSheets.includes(shared2)) {
    return;
  }
  root.adoptedStyleSheets = [shared2, ...root.adoptedStyleSheets];
}
var isShadowRoot = (node) => node.nodeType === 11 && "host" in node;
function sharedSheet(doc) {
  const view2 = doc.defaultView;
  if (!view2) {
    return;
  }
  let entry = constructed.get(doc);
  if (!entry) {
    constructed.set(
      doc,
      entry = { sheet: new view2.CSSStyleSheet(), version: -1 }
    );
  }
  if (entry.version !== rulesVersion) {
    entry.sheet.replaceSync(rules());
    entry.version = rulesVersion;
  }
  return entry.sheet;
}
var copiedStyles = /* @__PURE__ */ new WeakMap();
function copyStyles(doc) {
  if (!css) {
    return;
  }
  const entry = copiedStyles.get(doc);
  if (entry && entry.version === rulesVersion && entry.el?.isConnected) {
    return;
  }
  const id = documentStyle();
  writeStyle(doc, id, css);
  copiedStyles.set(doc, {
    el: doc.getElementById(id),
    version: rulesVersion
  });
}
var giving;
var givers = /* @__PURE__ */ new Set();
function sameAttrs(a, b) {
  if (!a) {
    return false;
  }
  let countA = 0;
  for (const key in a) {
    if (a[key] === void 0) {
      continue;
    }
    countA++;
    if (b[key] !== a[key]) {
      return false;
    }
  }
  let countB = 0;
  for (const key in b) {
    if (b[key] === void 0) {
      continue;
    }
    countB++;
  }
  return countA === countB;
}
function readAuthored(el, attrs2) {
  let authored;
  yieldToAuthor(attrs2, (name) => {
    ;
    (authored ??= []).push([name, el.getAttribute(name)]);
    return false;
  });
  return authored;
}
function sameAuthored(part) {
  if (!part.authored) {
    return true;
  }
  for (const [name, value] of part.authored) {
    if (part.el.getAttribute(name) !== value) {
      return false;
    }
  }
  return true;
}
var dependents = /* @__PURE__ */ new Set();
function reconfigureInside(el) {
  for (const dependent of dependents) {
    if (dependent !== el && el.contains(dependent)) {
      dependent.reconfigure();
    }
  }
}
var portals = /* @__PURE__ */ new WeakMap();
var passedOn = /* @__PURE__ */ new WeakMap();
function passPortalOn(container, to) {
  passedOn.set(container, to);
}
function inheritedPortal(el) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const target = portals.get(node);
    if (target) {
      return passedOn.has(target) ? passedOn.get(target) : target;
    }
  }
  return null;
}
var partOwners = /* @__PURE__ */ new WeakMap();
var isPartOf = (el, owner2) => partOwners.get(el) === owner2;
var slotParts = /* @__PURE__ */ new WeakMap();
function innerPart(part, owner2) {
  for (let node = part.el; node && node !== owner2; node = node.parentElement) {
    const other = slotParts.get(node);
    if (other === part) {
      return;
    }
    if (other?.el === part.el && registered3.has(other)) {
      return other;
    }
  }
}
function handOver(part) {
  part.dataSlot = void 0;
  const sharing = [];
  for (let node = part.el; node; node = node.parentElement) {
    const other = slotParts.get(node);
    if (other && other !== part && other.el === part.el && registered3.has(other)) {
      sharing.push(other);
    }
  }
  if (!sharing.length) {
    return;
  }
  part.el.removeAttribute("data-slot");
  markAuthored(part.el, "data-slot");
  for (const other of sharing) {
    other.lastAttrs = void 0;
    other.sync?.();
  }
}
var registered3 = /* @__PURE__ */ new WeakSet();
var flushes = [];
var binds;
function runEach(runs) {
  for (const run of runs) {
    try {
      run();
    } catch (error) {
      queueMicrotask(() => {
        throw error;
      });
    }
  }
}
function queueFlush(flush) {
  if (!flushes.length) {
    queueMicrotask(() => {
      const waiting = binds = [];
      runEach(flushes.splice(0));
      binds = void 0;
      runEach(waiting);
    });
  }
  flushes.push(flush);
}
var findOwnerAgain = /* @__PURE__ */ new WeakMap();
var hasRichValue = (props) => props.value !== void 0 && typeof props.value !== "string";
function propsAround(el, slot, owner2) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const part = slotParts.get(node);
    if (part?.slot !== slot || partOwners.get(node) !== owner2) {
      continue;
    }
    return part.keyed && hasRichValue(part.props) ? { ...part.props, value: part.props.id } : part.props;
  }
}
var ownerMatchers = /* @__PURE__ */ new Map();
var simpleTag = /^[a-z][a-z0-9-]*$/;
function matcherFor(selector) {
  let match = ownerMatchers.get(selector);
  if (match) {
    return match;
  }
  const parts = selector.split(",").map((part) => part.trim());
  if (parts.every((part) => simpleTag.test(part))) {
    if (parts.length === 1) {
      const tag = parts[0];
      match = (node) => node.localName === tag;
    } else {
      const tags = new Set(parts);
      match = (node) => tags.has(node.localName);
    }
  } else {
    match = (node) => node.matches(selector);
  }
  ownerMatchers.set(selector, match);
  return match;
}
function findOwner(el, selector) {
  const match = matcherFor(selector);
  const target = el.getAttribute("for");
  if (target) {
    const root = el.getRootNode();
    const owner2 = "getElementById" in root ? root.getElementById(target) : null;
    if (owner2 && match(owner2)) {
      return owner2;
    }
  }
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (match(node)) {
      return node;
    }
    const owner2 = partOwners.get(node);
    if (owner2 && match(owner2)) {
      return owner2;
    }
  }
}
var unmatched2 = /* @__PURE__ */ new WeakMap();
function findContainer(el, selector) {
  for (let root = el.getRootNode(); ; root = root.host.getRootNode()) {
    const container = root.querySelector(selector);
    if (container) {
      return container;
    }
    if (!isShadowRoot(root)) {
      break;
    }
  }
  if (unmatched2.get(el) !== selector) {
    warn(
      `<${el.localName}> container="${selector}" matches no element yet, so it renders in place. A container rendered later is used from its next open.`
    );
  }
  unmatched2.set(el, selector);
  return null;
}
function whenGone(el, run) {
  queueMicrotask(() => {
    if (!el.isConnected) {
      run();
    }
  });
}
var formStates = /* @__PURE__ */ new WeakMap();
var bindInternals2 = (el, internals, options) => {
  formStates.set(el, options.state);
  return bindElementInternals(el, internals, options);
};
function formAssociated(Base) {
  return class extends Base {
    static formAssociated = true;
    #internals;
    constructor() {
      super();
      this.#internals = this.attachInternals();
      attachFormInternals(this, this.#internals, bindInternals2);
    }
    get form() {
      return this.#internals.form;
    }
    get labels() {
      return this.#internals.labels;
    }
    get name() {
      return this.getAttribute("name") ?? "";
    }
    set name(value) {
      this.setAttribute("name", value);
    }
    get validity() {
      return this.#internals.validity;
    }
    get validationMessage() {
      return this.#internals.validationMessage;
    }
    get willValidate() {
      return this.#internals.willValidate;
    }
    checkValidity() {
      return this.#internals.checkValidity();
    }
    reportValidity() {
      return this.#internals.reportValidity();
    }
    setCustomValidity(message) {
      if (!formCallback(this, "customValidity", message)) {
        this.#internals.setValidity(
          message ? { customError: true } : {},
          message
        );
      }
    }
    formResetCallback() {
      pendingRestores.delete(this);
      formCallback(this, "reset");
    }
    formDisabledCallback(disabled) {
      formCallback(this, "disabled", disabled);
    }
    formStateRestoreCallback(state, mode) {
      pendingRestores.delete(this);
      if (!restoreQuietly(this, state, mode)) {
        restoreOnceBound(this, state, mode);
      }
    }
  };
}
var defaultOf = (name) => `default${name[0].toUpperCase()}${name.slice(1)}`;
function defineRootElement(tagName, primitive, config) {
  if (!claimTag(tagName)) {
    return;
  }
  const schema = {
    debug: "boolean",
    ...config.attributes
  };
  const schemaEntries = compileSchema(schema);
  setDisplay(tagName, config.display, "align" in schema);
  const state = config.state ?? {};
  const stateEntries = Object.entries(state);
  const stateKeys = stateEntries.map(([name]) => name);
  const stateDefaults = stateKeys.map(defaultOf);
  const hostEntries = Object.entries(config.host ?? {});
  const childEntries = Object.entries(config.children ?? {});
  const upgradeKeys = [
    ...stateKeys,
    ...config.properties ?? [],
    ...schemaEntries.map(([name]) => name)
  ];
  const ownPrefix = `ui-sdk-${tagName.replace(/^ui-/, "")}-`;
  const hasSurroundingOptions = !!config.options && config.options.length > 0;
  const optionsOf = (el, properties, rendered2) => {
    const options = readAttributes(el, schemaEntries);
    if (rendered2.size) {
      for (const name of rendered2) {
        delete options[name];
      }
    }
    for (const name in properties) {
      const value = properties[name];
      if (value !== void 0) {
        options[name] = value;
      }
    }
    for (let i = 0; i < stateKeys.length; i++) {
      const name = stateKeys[i];
      if (!(name in options)) {
        continue;
      }
      const fallback = stateDefaults[i];
      if (!(fallback in options)) {
        options[fallback] = options[name];
      }
      delete options[name];
    }
    const extra = config.options?.(el);
    if (extra) {
      Object.assign(options, extra);
    }
    return options;
  };
  customElements.define(
    tagName,
    class Owner extends (config.formAssociated ? formAssociated(HTMLElement) : HTMLElement) {
      static observedAttributes = [
        ...schemaEntries.map(([, attr]) => attr),
        ...semantics
      ];
      #view;
      // Kept for the element, so one put back on the page keeps the id its
      // controls already point at, like a label whose `target` holds the id.
      #ownId;
      get #instance() {
        return instances.get(this);
      }
      // The controller's methods. Internals stay out of reach.
      get api() {
        if (!this.#instance) {
          return void 0;
        }
        return this.#view ??= controllerView(
          this,
          this.#instance.api,
          config.api ?? []
        );
      }
      #parts = /* @__PURE__ */ new Set();
      #pending = /* @__PURE__ */ new Set();
      #connected = false;
      #rendering = false;
      #rendered = /* @__PURE__ */ new Set();
      #applying = /* @__PURE__ */ new Set();
      #stale = /* @__PURE__ */ new Set();
      // Left the page and destroyed its instance, which a reconnect replaces.
      #gone = false;
      #properties = {};
      // State properties set while there's no live instance, like before the
      // element connects, where the next instance starts.
      #state = {};
      // What a form-associated element reported to its form when it left,
      // which it restores when it's back.
      #saved;
      static {
        for (const [name, { get, set }] of stateEntries) {
          Object.defineProperty(Owner.prototype, name, {
            get() {
              if (name in this.#state) {
                return this.#state[name];
              }
              return this.#instance ? get(this.#instance.api) : void 0;
            },
            set(given) {
              wroteFromScript(this);
              const value = typeof given === "string" && schema[name] === "list" ? parseAttribute("list", given) : given;
              if (this.#instance && !this.#gone) {
                this.#quietly(() => set(this.#instance.api, value));
              } else {
                this.#state[name] = value;
              }
            }
          });
        }
        for (const name of config.properties ?? []) {
          Object.defineProperty(Owner.prototype, name, {
            get() {
              return this.#properties[name];
            },
            set(value) {
              if (Object.is(this.#properties[name], value)) {
                return;
              }
              this.#properties[name] = value;
              if (!this.#connected) {
                return;
              }
              this.#configure();
              this.#render();
            }
          });
        }
        reflectAttributes(
          Owner.prototype,
          schema,
          config.defaults
        );
      }
      // Options come from attributes and properties, with `defaults` over them.
      // Re-read them into the instance.
      #configure(defaults2) {
        this.#instance?.setOptions(
          withEvents(
            this,
            {
              ...optionsOf(this, this.#properties, this.#rendered),
              ...defaults2,
              id: this.#instance.id
            },
            config.silent,
            config.actions,
            config.events
          )
        );
      }
      attributeChangedCallback(name, previous, value) {
        markAuthored(this, name);
        if (semantics.includes(name)) {
          return;
        }
        const key = name.replace(
          /-(\w)/g,
          (_, char) => char.toUpperCase()
        );
        if (key in state && value !== previous && !this.#rendering) {
          wroteFromScript(this);
        }
        if (!this.#rendering || value === null) {
          this.#rendered.delete(key);
        } else if (previous === null) {
          this.#rendered.add(key);
        }
        if (!this.#connected) {
          return;
        }
        this.#configure();
        reconfigureInside(this);
        if (!(key in state) || value === previous) {
          return;
        }
        const type = schema[key];
        const cleared = type === "boolean" ? false : type === "list" ? [] : null;
        this.#quietly(
          () => state[key].set(
            this.#instance.api,
            value === null ? cleared : parseAttribute(type, value)
          )
        );
      }
      // State set from script commits without events, like a native input's
      // `value`, so a page that renders the state back never hears its own write.
      #quietly(write) {
        const nested = quiet.has(this);
        quiet.add(this);
        try {
          writeFromScript(this, write);
        } finally {
          if (!nested) {
            quiet.delete(this);
            validityChanged(this);
          }
        }
      }
      connectedCallback() {
        adoptStyles(this);
        if (inDragPreview(this)) {
          return;
        }
        if (this.#connected) {
          for (const part of this.#parts) {
            elementMoved(part.el);
            part.given = void 0;
          }
          if (giving) {
            this.#giveAll();
          }
          if (config.options) {
            this.#configure();
          }
          return;
        }
        upgradeProperties(this, upgradeKeys);
        for (const [name, value] of hostEntries) {
          if (!this.hasAttribute(name)) {
            this.setAttribute(name, value);
          }
        }
        const hasPendingState = Object.keys(this.#state).length > 0;
        const restore = this.#gone && !hasPendingState ? this.#saved : void 0;
        const starts = {};
        let hasStarts = false;
        if (this.#gone && restore === void 0) {
          for (const [name, { get }] of stateEntries) {
            starts[name] = get(this.#instance.api);
            hasStarts = true;
          }
        }
        if (hasPendingState) {
          Object.assign(starts, this.#state);
          this.#state = {};
          hasStarts = true;
        }
        if (this.#gone) {
          instances.delete(this);
          this.#view = void 0;
          this.#gone = false;
          this.#saved = void 0;
        }
        let instance = this.#instance;
        if (instance) {
          this.#configure();
        } else {
          const initialOptions = optionsOf(
            this,
            this.#properties,
            this.#rendered
          );
          if (hasStarts) {
            for (const name in starts) {
              ;
              initialOptions[defaultOf(name)] = starts[name];
            }
          }
          ;
          initialOptions.id = this.id || (this.#ownId ??= `${ownPrefix}${++count}`);
          instance = primitive(
            withEvents(
              this,
              initialOptions,
              config.silent,
              config.actions,
              config.events
            )
          );
          instances.set(this, instance);
        }
        if (config.formAssociated && hasStarts) {
          const base = instance.startState(
            optionsOf(this, this.#properties, this.#rendered)
          );
          const defaults2 = {};
          for (const name in starts) {
            defaults2[defaultOf(name)] = base[name];
          }
          this.#configure(defaults2);
        }
        this.#connected = true;
        givers.add(this.#giveAll);
        if (hasSurroundingOptions) {
          dependents.add(this);
        }
        if (config.self) {
          const el = boundElement(this, config.target);
          if (el) {
            this.#registerSelf(el);
          } else {
            warn(`<${tagName}> needs an element inside it.`);
          }
        }
        for (const [slot, find] of childEntries) {
          const child = find(this);
          if (child) {
            this.#registerChild(slot, child);
          } else if (!config.optionalChildren?.includes(slot)) {
            warn(
              `<${tagName}> needs its native element inside it for "${slot}".`
            );
          }
        }
        if (config.children || config.target) {
          this.#childObserver = new MutationObserver(() => {
            this.#syncChildren();
            this.#syncSelf();
          });
          this.#childObserver.observe(this, { childList: true });
        }
        this.#render();
        if (this.id) {
          const root = this.getRootNode();
          for (const el of root.querySelectorAll(
            `[for="${CSS.escape(this.id)}"]`
          )) {
            findOwnerAgain.get(el)?.();
          }
        }
        if (restore !== void 0) {
          restoreOnceBound(this, restore, "restore");
        }
      }
      #renderCleanup;
      // Runs only while connected, when the instance exists.
      #render() {
        this.#renderCleanup?.();
        this.#renderCleanup = config.render?.(this, this.#instance) || void 0;
      }
      reconfigure() {
        if (this.#connected) {
          this.#configure();
        }
      }
      #childParts = /* @__PURE__ */ new Map();
      #childObserver;
      #selfPart;
      // An own slot on a wrapped element, like a Button's <button>, shares it
      // with the parts around it, so it's found as the inner one.
      #registerSelf(el) {
        this.#selfPart = { slot: config.self, el, props: {} };
        if (el !== this) {
          slotParts.set(this, this.#selfPart);
        }
        this.register(this.#selfPart);
      }
      // The element the own slot binds was replaced: the new one binds instead.
      #syncSelf() {
        if (!config.self || !config.target) {
          return;
        }
        const el = boundElement(this, config.target);
        if (el === this.#selfPart?.el) {
          return;
        }
        if (this.#selfPart) {
          this.unregister(this.#selfPart);
        }
        this.#selfPart = void 0;
        this.#configure();
        if (el) {
          this.#registerSelf(el);
        }
      }
      #registerChild(slot, el) {
        const part = {
          slot,
          el,
          props: config.childProps?.read?.(el) ?? {}
        };
        if (config.childProps) {
          part.observer = new MutationObserver(() => {
            part.props = config.childProps.read?.(el) ?? {};
            this.#configure();
            this.update(part, false);
          });
          part.observer.observe(el, {
            attributeFilter: config.childProps.attributes
          });
        }
        this.#childParts.set(slot, part);
        this.register(part);
      }
      #syncChildren() {
        for (const [slot, find] of Object.entries(config.children ?? {})) {
          const child = find(this);
          const current = this.#childParts.get(slot);
          if (current?.el === child) {
            continue;
          }
          if (current) {
            this.unregister(current);
            this.#childParts.delete(slot);
          }
          if (child) {
            this.#registerChild(slot, child);
          }
        }
      }
      disconnectedCallback() {
        whenGone(this, () => {
          this.#saved = formStates.get(this)?.();
          this.#renderCleanup?.();
          this.#renderCleanup = void 0;
          this.#childObserver?.disconnect();
          this.#childObserver = void 0;
          this.#childParts.clear();
          this.#selfPart = void 0;
          this.#connected = false;
          dependents.delete(this);
          givers.delete(this.#giveAll);
          for (const part of this.#parts) {
            this.unregister(part);
          }
          this.#instance?.destroy();
          this.#gone = true;
        });
      }
      // Parts register as they upgrade, in no useful order. They sync together a
      // microtask later in DOM order, so a trigger binds before an open popup.
      register(part) {
        this.#parts.add(part);
        registered3.add(part);
        part.sync = () => this.#pending.has(part) || this.#sync(part);
        if (!this.#pending.size) {
          queueFlush(() => this.#flush());
        }
        this.#pending.add(part);
      }
      #flush() {
        const parts = this.#pending.size > 1 ? inDocumentOrder([...this.#pending]) : [...this.#pending];
        this.#pending.clear();
        for (const part of parts) {
          if (!this.#parts.has(part)) {
            continue;
          }
          if (part.reread) {
            part.props = part.reread();
          }
          if (part.feature) {
            this.#instance.use(part.feature);
          }
          this.#watch(part);
          this.#sync(part);
        }
      }
      // Syncs a part again when a change can affect it, so a highlight change
      // reaches the two items it moves between, not every part. Live state is
      // written by the core, so only changes to state that affects rendering
      // apply attributes again. A part that selects on a live key, like an
      // item on the highlight, hears that key alone, and has nothing to apply.
      #watch(part) {
        const instance = this.#instance;
        part.unwatch?.();
        const record2 = instance.part(part.slot, part.props);
        part.record = record2;
        part.selected = selectedKeys(record2);
        part.version = renderVersion(instance);
        part.unwatch = subscribe(record2, (liveOnly) => {
          if (present(record2) !== part.shown) {
            part.version = renderVersion(instance);
            return this.#sync(part);
          }
          if (liveOnly) {
            return;
          }
          const version = renderVersion(instance);
          if (version === part.version) {
            return;
          }
          part.version = version;
          this.#sync(part);
        });
      }
      unregister(part) {
        this.#parts.delete(part);
        part.unwatch?.();
        part.unwatch = void 0;
        part.observer?.disconnect();
        part.observer = void 0;
        this.#unbind(part);
        releaseAttrs(part.el, this.#channel, part.el.isConnected ? [] : ["src"]);
        giving?.release(part, `${this.#channel}:given`);
        part.record = void 0;
        part.lastAttrs = void 0;
        part.disconnect?.();
        part.disconnect = void 0;
        this.#restore(part);
        registered3.delete(part);
        this.#pending.delete(part);
        handOver(part);
      }
      // Binds every bound part again, in DOM order, for what they found when
      // they bound, like the menubar a menu joins, which may upgrade later.
      rebind() {
        const parts = inDocumentOrder(
          [...this.#parts].filter((part) => !this.#pending.has(part))
        );
        for (const part of parts) {
          this.#unbind(part);
          part.record = void 0;
          part.lastAttrs = void 0;
        }
        for (const part of parts) {
          this.#sync(part);
        }
      }
      // Props changed. A new key needs a new binding. Other parts can depend on
      // this one's props, like radio items on their group's value, or on its
      // attributes, like toolbar items on their group's `disabled`, so they
      // read their props again and sync too.
      update(part, rebind) {
        if (this.#pending.has(part) || !this.#parts.has(part)) {
          return;
        }
        this.#rewatch(part, rebind);
        this.#sync(part);
        for (const other of this.#parts) {
          if (other === part || this.#pending.has(other)) {
            continue;
          }
          if (other.reread) {
            const previous = other.props;
            other.props = other.reread();
            this.#rewatch(other, rekeyed(previous, other.props));
          }
          this.#sync(other);
        }
        reconfigureInside(part.el);
      }
      #rewatch(part, rebind) {
        if (rebind) {
          this.#unbind(part);
          part.lastAttrs = void 0;
        }
        const record2 = this.#instance.part(part.slot, part.props);
        const changed2 = record2 !== part.record || selectedKeys(record2) !== part.selected;
        part.record = record2;
        if (changed2) {
          this.#watch(part);
        }
      }
      #sync(part) {
        if (this.#applying.has(part)) {
          return void this.#stale.add(part);
        }
        adoptStyles(part.el);
        const instance = this.#instance;
        const record2 = instance.part(part.slot, part.props);
        part.record = record2;
        part.disconnect ??= connect(record2, part.el);
        part.shown = present(record2);
        if (part.shown) {
          const target = this.#portalTarget(part);
          if (target !== void 0 && this.#moves(part, target)) {
            this.#unbind(part);
            this.#move(part, target);
          }
          const attrs2 = attrs(record2);
          if (attrs2.hidden === void 0 && (conditional(record2) || "hidden" in attrs2)) {
            part.el.removeAttribute("hidden");
          }
          this.#apply(part, attrs2);
          if (binds) {
            binds.push(() => {
              if (!part.unbind && part.shown && this.#parts.has(part)) {
                this.#bind(
                  part,
                  part.record ?? this.#instance.part(part.slot, part.props)
                );
              }
            });
          } else if (!part.unbind) {
            this.#bind(part, record2);
          }
        } else {
          if (part.unbind) {
            this.#apply(part, attrs(record2));
            this.#unbind(part);
          }
          part.lastAttrs = void 0;
          if (!part.el.hasAttribute("hidden")) {
            part.el.setAttribute("hidden", "");
          }
          if (!part.el.hasAttribute("data-slot")) {
            part.el.setAttribute(
              "data-slot",
              part.slot === "root" ? instance.name : `${instance.name}-${part.slot}`
            );
          }
          this.#restore(part);
        }
      }
      // Binding and unbinding can change state, which syncs parts again. The part
      // counts as bound from the start, so a nested sync never binds it twice,
      // and as unbound from the start, so it never unbinds twice.
      #bind(part, record2) {
        let cleanup;
        let unbound = false;
        part.unbind = () => {
          unbound = true;
          cleanup?.();
        };
        cleanup = bind(record2, part.el);
        if (part.deferValue) {
          part.deferValue = false;
          if (!unbound) this.#sync(part);
        }
        if (unbound) {
          cleanup();
        }
      }
      #unbind(part) {
        const unbind = part.unbind;
        part.unbind = void 0;
        unbind?.();
      }
      // Where a portaled slot's part belongs: a container, or null for in
      // place. Undefined for slots that never move.
      #portalTarget(part) {
        if (!config.portal?.slots.includes(part.slot)) {
          return void 0;
        }
        return portalTarget(config.portal.container(this, part));
      }
      #moves(part, target) {
        return target ? part.el.parentNode !== target : !!part.placeholder;
      }
      // Moves a part into its container, or back in place for null.
      #move(part, target) {
        this.#restore(part);
        if (!target) {
          return;
        }
        part.placeholder = document.createComment(`${tagName} ${part.slot}`);
        part.el.replaceWith(part.placeholder);
        target.appendChild(part.el);
        portals.set(part.el, target);
        renderedAt(part.el, () => part.placeholder);
      }
      // The attributes given from around the root, found from the root, so a
      // part moved into a container keeps them. Written again with the part's
      // own, so a class a framework wrote over comes back.
      #give(part) {
        giving?.give(this, primitive, part, `${this.#channel}:given`);
      }
      #giveAll = () => {
        for (const part of this.#parts) {
          this.#give(part);
        }
      };
      // An attribute the owner writes on itself is state, not an option, like a
      // grouped checkbox's `disabled` from its group, so it never disables it for good.
      #apply(part, attrs2) {
        if (!part.unbind && attrs2.value !== void 0 && part.el.localName === "input" && part.el.value !== part.el.defaultValue) {
          part.deferValue = true;
        }
        if (part.deferValue) attrs2 = { ...attrs2, value: void 0 };
        const inner = innerPart(part, this);
        if (inner?.dataSlot) {
          attrs2 = { ...attrs2, "data-slot": inner.dataSlot };
        }
        if (giving) {
          this.#give(part);
        }
        if (sameAttrs(part.lastAttrs, attrs2) && sameAuthored(part)) {
          return;
        }
        part.lastAttrs = attrs2;
        part.dataSlot = attrs2["data-slot"];
        const rendering = this.#rendering;
        this.#rendering = part.el === this;
        this.#applying.add(part);
        try {
          applyRenderAttrs(part.el, attrs2, this.#channel);
          part.authored = readAuthored(part.el, attrs2);
        } finally {
          this.#rendering = rendering;
          this.#applying.delete(part);
        }
        if (this.#stale.delete(part)) {
          this.#sync(part);
        }
      }
      // What the owner writes on its parts' elements. By host, not instance, so
      // one put back on the page replaces what its last instance wrote, like its parts' ids.
      get #channel() {
        return `render:${autoId(this)}`;
      }
      #restore(part) {
        if (!part.placeholder) {
          return;
        }
        part.placeholder.replaceWith(part.el);
        part.placeholder = void 0;
        portals.delete(part.el);
      }
    }
  );
}
var stringAttributes = /* @__PURE__ */ new Set(["payload"]);
function definePartElement(tagName, config) {
  if (!claimTag(tagName)) {
    return;
  }
  const schema = config.props ?? {};
  const schemaEntries = compileSchema(schema);
  const properties = config.properties ?? [];
  const fromAttribute = properties.filter((name) => stringAttributes.has(name));
  const fromAttributeSet = new Set(fromAttribute);
  const fromEntries = Object.entries(config.from ?? {});
  const ids = config.ids ?? [];
  const upgradeKeys = [...properties, ...schemaEntries.map(([name]) => name)];
  setDisplay(tagName, config.display, "align" in schema);
  customElements.define(
    tagName,
    class PartElement extends (config.formAssociated ? formAssociated(HTMLElement) : HTMLElement) {
      static observedAttributes = [
        ...schemaEntries.map(([, attr]) => attr),
        ...fromAttribute,
        "for",
        ...semantics
      ];
      #owner;
      #part;
      #properties;
      static {
        for (const name of properties) {
          const fromAttr = fromAttributeSet.has(name);
          Object.defineProperty(PartElement.prototype, name, {
            get() {
              const value = this.#properties?.[name];
              if (fromAttr) {
                return value !== void 0 ? value : this.getAttribute(name) ?? void 0;
              }
              return value ?? (schema[name] && readAttribute(this, name, schema[name]));
            },
            set(value) {
              ;
              (this.#properties ??= {})[name] = value;
              this.attributeChangedCallback("");
            }
          });
        }
        reflectAttributes(
          PartElement.prototype,
          schema,
          config.defaults,
          fromEntries.map(([name]) => name)
        );
      }
      // What the element says itself, its attributes and properties, wins
      // over what its surroundings give it.
      #props() {
        const props = readAttributes(this, schemaEntries);
        if (config.context) {
          const ctx = config.context(this);
          for (const key in ctx) {
            if (!(key in props)) {
              props[key] = ctx[key];
            }
          }
        }
        for (const name of properties) {
          const value = this.#properties?.[name];
          if (value !== void 0) {
            props[name] = value;
          } else if (fromAttributeSet.has(name) && this.hasAttribute(name)) {
            props[name] = this.getAttribute(name);
          }
        }
        for (const [name, { slot, prop }] of fromEntries) {
          props[name] ??= propsAround(this, slot, this.#owner)?.[prop];
        }
        for (const name of ids) {
          props[name] ??= autoId(this);
        }
        if (props.value === void 0 && props.id === void 0) {
          props.id = autoId(this);
        }
        if (config.keyed && hasRichValue(props)) {
          props.id ??= instanceOf(this.#owner)?.api.internal.keyOf(
            props.value
          );
        }
        return withEvents(this, props, emptyList, config.actions);
      }
      // Watches the children for the element the part binds, which can come
      // later or be replaced, like a framework's conditional content.
      #children;
      #undefinedTags = /* @__PURE__ */ new Set();
      connectedCallback() {
        if (inDragPreview(this)) {
          return;
        }
        upgradeProperties(this, upgradeKeys);
        adoptStyles(this);
        if ((config.target || this.hasAttribute("as-child")) && !this.#children) {
          this.#children = new MutationObserver(() => this.#retarget());
          this.#children.observe(this, { childList: true });
        }
        if (config.target && deepTargets.has(config.target)) {
          this.#retargetOnceDefined();
        }
        const owner2 = findOwner(this, config.owner) ?? this.#owner;
        if (!owner2) {
          return queueMicrotask(() => this.#findOwnerLater());
        }
        if (!("register" in owner2)) {
          customElements.whenDefined(owner2.localName).then(() => this.isConnected && this.connectedCallback());
          return;
        }
        if (owner2 === this.#owner && this.#part && registered3.has(this.#part)) {
          return;
        }
        if (this.#owner && this.#part) {
          this.#owner.unregister(this.#part);
        }
        const el = boundElement(this, config.target);
        if (!el) {
          return queueMicrotask(() => {
            if (this.isConnected && !this.#part && !boundElement(this, config.target)) {
              warn(`<${tagName}> needs an element inside it.`);
            }
          });
        }
        if (!this.#part) {
          config.render?.(this);
          if (this.#part) {
            return;
          }
        }
        this.#owner = owner2;
        const hasReread = Boolean(config.context || config.from);
        this.#part = {
          slot: config.slot,
          feature: config.feature,
          el,
          props: hasReread ? {} : this.#props(),
          reread: hasReread ? () => this.#props() : void 0,
          keyed: config.keyed
        };
        partOwners.set(this, owner2);
        slotParts.set(this, this.#part);
        owner2.register(this.#part);
      }
      // Put back on the page, a part can connect before what leads to its owner
      // does, like an item in a list its owner renders again. Warned only when
      // the owner is still missing once the task's other elements connected.
      #findOwnerLater() {
        if (!this.isConnected || this.#owner) {
          return;
        }
        if (findOwner(this, config.owner)) {
          this.connectedCallback();
        } else if (config.alone) {
          config.alone(boundElement(this, config.target) ?? this, this);
        } else if (!this.hasAttribute("for")) {
          warn(`<${tagName}> must be inside ${config.owner}.`);
        }
      }
      // A component inside, defined after this part, may bind the element
      // `target` picked, like a nested popover's trigger button.
      #retargetOnceDefined() {
        for (const inner of this.querySelectorAll(":not(:defined)")) {
          const tag = inner.localName;
          if (!this.#undefinedTags.has(tag)) {
            this.#undefinedTags.add(tag);
            const ref2 = new WeakRef(this);
            customElements.whenDefined(tag).then(() => {
              const part = ref2.deref();
              if (part) {
                part.#undefinedTags.delete(tag);
                part.#retarget();
              }
            });
          }
        }
      }
      // The element the part binds came, left or was replaced: the part lets go
      // of the old one and registers again with what's there now. One the owner
      // moved into a portal, like an input a sheet puts in its header, stays bound.
      #retarget() {
        const old = this.#part?.el;
        if (!this.isConnected || old && portals.has(old)) {
          return;
        }
        const el = boundElement(this, config.target);
        if (el === (old ?? null)) {
          return;
        }
        if (this.#owner && this.#part) {
          this.#owner.unregister(this.#part);
        }
        this.#owner = void 0;
        this.#part = void 0;
        if (el) {
          this.connectedCallback();
        }
      }
      disconnectedCallback() {
        whenGone(this, () => {
          this.#children?.disconnect();
          this.#children = void 0;
          if (this.#owner && this.#part) {
            this.#owner.unregister(this.#part);
          }
          partOwners.delete(this);
          slotParts.delete(this);
          this.#owner = void 0;
          this.#part = void 0;
        });
      }
      attributeChangedCallback(name) {
        markAuthored(this, name);
        if (semantics.includes(name)) {
          return;
        }
        if (name === "for") {
          if (this.hasAttribute("for") && !findOwnerAgain.has(this)) {
            findOwnerAgain.set(this, () => {
              if (this.isConnected) {
                this.connectedCallback();
              }
            });
          }
          if (!this.isConnected) {
            return;
          }
          if (!findOwner(this, config.owner) && this.#owner && this.#part) {
            this.#owner.unregister(this.#part);
            this.#owner = void 0;
            partOwners.delete(this);
          }
          this.connectedCallback();
          return;
        }
        if (!this.#owner || !this.#part) {
          if (config.alone && this.isConnected && !findOwner(this, config.owner)) {
            config.alone(boundElement(this, config.target) ?? this, this);
          }
          return;
        }
        const previous = this.#part.props;
        this.#part.props = this.#props();
        const next2 = this.#part.props;
        const rebind = rekeyed(previous, next2) || !!config.rebind?.some((name2) => previous[name2] !== next2[name2]);
        this.#owner.update(this.#part, rebind);
        config.changed?.(this);
      }
    }
  );
}
var rootTags = /* @__PURE__ */ new WeakMap();
var rootTargets = /* @__PURE__ */ new Map();
function elementProps(props, schema, kinds = {}, own = false) {
  const attributes = {};
  const properties = [];
  const ids = [];
  const actions = [];
  let keyed = false;
  const from = {};
  for (const [name, spec] of Object.entries({ ...props, ...kinds })) {
    if (!spec) {
      continue;
    }
    if (typeof spec === "object") {
      const [slot, prop = name] = spec.from.split(".");
      if (slot in schema.slots) {
        from[name] = { slot, prop };
      }
      if (!(own && slot in schema.slots) && !(name in kinds)) {
        continue;
      }
    }
    const kind = typeof spec === "object" ? spec.kind : spec;
    if (kind === "value") {
      properties.push(name);
    } else if (kind === "action") {
      actions.push(name);
    } else if (kind === "id") {
      ids.push(name);
    } else if (kind === "key") {
      keyed = true;
    }
    if (kind === "value" || kind === "action" || kind === "callback") {
      continue;
    }
    if (name !== "id" || name in kinds) {
      attributes[name] = kind === "id" || kind === "key" ? "string" : kind;
    }
  }
  return {
    attributes,
    properties,
    ids,
    actions,
    keyed,
    from: Object.keys(from).length ? from : void 0
  };
}
var popupTargets = ["anchor", "initialFocus", "finalFocus"];
var tagOf = (tagOrOptions) => typeof tagOrOptions === "string" ? { tag: tagOrOptions } : tagOrOptions;
function partElement(primitive, key, tagOrOptions, root, own = false) {
  const schema = schemaOf(primitive);
  if (key === "root") {
    const {
      tag: tag2,
      self,
      kinds: kinds2,
      properties: properties2 = [],
      ...options2
    } = tagOf(tagOrOptions);
    rootTags.set(primitive, [
      .../* @__PURE__ */ new Set([...rootTags.get(primitive) ?? [], tag2])
    ]);
    rootTargets.set(tag2, options2.target);
    const { debug: _debug, ...optionSchema } = schema.options;
    const props2 = elementProps(optionSchema, schema, kinds2);
    const config2 = {
      ...options2,
      self: self ?? ("root" in schema.slots && !options2.children?.root ? "root" : void 0),
      attributes: props2.attributes,
      // Live state has its own property.
      properties: [.../* @__PURE__ */ new Set([...props2.properties, ...properties2])].filter(
        (name) => !options2.state?.[name]
      ),
      actions: props2.actions
    };
    return { kind: "owner", key, tagName: tag2, config: config2 };
  }
  const {
    tag,
    slot = key,
    owners = [],
    kinds,
    properties = [],
    ...options
  } = tagOf(tagOrOptions);
  const roots3 = rootTags.get(primitive);
  if (!roots3) {
    throw new Error(
      `<${tag}> is a part of ${primitive.name}: define its root first.`
    );
  }
  const slotSchema = schema.slots[slot] ?? (options.feature?.slots[slot] && (options.feature.slots[slot].props ?? {}));
  if (!slotSchema) {
    throw new Error(`<${tag}>: ${primitive.name} has no ${slot} slot.`);
  }
  const { attributes, ...props } = elementProps(slotSchema, schema, kinds, own);
  const config = {
    ...options,
    slot,
    owner: [.../* @__PURE__ */ new Set([...root ? [root] : [], ...roots3, ...owners])].join(
      ", "
    ),
    props: attributes,
    ...props,
    // A popup content's `anchor`, `initialFocus` and `finalFocus` are selector
    // attributes, or an element (or a point, or a function) set as the property.
    properties: [
      .../* @__PURE__ */ new Set([
        ...props.properties,
        ...properties,
        ...popupTargets.filter((name) => name in slotSchema)
      ])
    ]
  };
  return { kind: "part", key, tagName: tag, config };
}
function partElements(primitive, tags, own = false) {
  const { root, ...parts } = tags;
  const owner2 = partElement(primitive, "root", root, void 0, own);
  return [
    owner2,
    ...Object.entries(
      parts
    ).flatMap(
      ([key, tag]) => tag ? [partElement(primitive, key, tag, owner2.tagName, own)] : []
    )
  ];
}
function defineElement(primitive, element2) {
  if (element2.kind === "owner") {
    defineRootElement(element2.tagName, primitive, element2.config);
  } else {
    definePartElement(element2.tagName, element2.config);
  }
}
var pascal = (name) => name.replace(/(^|-)(\w)/g, (_, _dash, char) => char.toUpperCase());
function createParts(primitive, tags, own = false) {
  const parts = {};
  for (const element2 of partElements(primitive, tags, own)) {
    defineElement(primitive, element2);
    parts[pascal(element2.key)] = typeof customElements === "undefined" ? void 0 : customElements.get(element2.tagName);
  }
  return parts;
}
function definePart(primitive, slot, tagOrOptions) {
  defineElement(primitive, partElement(primitive, slot, tagOrOptions));
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/list.js
var templateOf = (el) => el?.querySelector(":scope > template") ?? null;
function copy(template, tagName, deep = true) {
  const model = template?.content.querySelector(tagName);
  return model ? model.cloneNode(deep) : document.createElement(tagName);
}
function element(tagName, attributes = {}, text, template) {
  const el = copy(template, tagName);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === void 0 || value === false) {
      continue;
    }
    el.setAttribute(name, value === true ? "" : value);
  }
  if (text) {
    const slot = el.querySelector(`${tagName}-text`);
    if (slot) {
      slot.textContent = text;
    } else {
      el.prepend(text);
    }
  }
  return el;
}
function listAttribute(value) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}
var itemText = {
  context: (el) => ({
    text: el.textContent || (el.parentElement?.closest(el.localName.replace(/-text$/, ""))?.getAttribute("label") ?? ""),
    write: true
  }),
  kinds: { text: null, write: null }
};
var stashedEmpty = {
  display: "block",
  context: () => ({ stash: true }),
  kinds: { stash: null }
};
function renderListItems(prefix, items, toKey = (value) => String(value), template) {
  return items.map((entry) => {
    if (typeof entry === "string") {
      return element(
        `${prefix}-item`,
        { value: entry, label: entry },
        entry,
        template
      );
    }
    if ("type" in entry && entry.type === "separator") {
      return element(`${prefix}-separator`, {}, "", template);
    }
    if ("type" in entry && entry.type === "group") {
      const group = copy(template, `${prefix}-group`, false);
      if (entry.label) {
        group.append(
          element(`${prefix}-group-label`, {}, entry.label, template)
        );
      }
      group.append(...renderListItems(prefix, entry.items, toKey, template));
      return group;
    }
    const data = entry;
    const el = element(
      `${prefix}-item`,
      { value: toKey(data.value), label: data.label, disabled: data.disabled },
      data.label,
      template
    );
    if (data.keywords) {
      el.setAttribute("keywords", data.keywords.join(","));
    }
    if (data.shortcut) {
      el.setAttribute("shortcut", data.shortcut);
    }
    return el;
  });
}
function valuesOf(keys, items, itemToValue) {
  if (!items) {
    return keys;
  }
  const byKey = new Map(
    flattenData(items, (value) => itemKey(value, itemToValue)).map((entry) => [
      entry.key,
      entry
    ])
  );
  return keys.map((key) => byKey.get(key)?.value ?? key);
}
function adoptDefaultValue(el, items, api) {
  const start = el.getAttribute("default-value") ?? el.getAttribute("value");
  if (start === null || !items || !api) {
    return;
  }
  const multiple = el.hasAttribute("multiple") && el.getAttribute("multiple") !== "false";
  const keys = multiple ? listAttribute(start) : [start];
  const current = api.getValue();
  const named2 = multiple ? Array.isArray(current) && current.length === keys.length && current.every((value, index) => value === keys[index]) : current === keys[0];
  if (!named2) {
    return;
  }
  const values = valuesOf(keys, items, api.internal.options().itemToValue);
  if (values.every((value, index) => value === keys[index])) {
    return;
  }
  api.internal.adoptValue(multiple ? values : values[0]);
}
var madeFrom = /* @__PURE__ */ new WeakMap();
function placeItems(list, fresh, owned, selectAll) {
  const kept = /* @__PURE__ */ new Map();
  for (const child of list.children) {
    const made = madeFrom.get(child);
    if (made !== void 0 && owned(child) && !kept.has(made)) {
      kept.set(made, child);
    }
  }
  const items = fresh.map((el) => {
    const made = el.outerHTML;
    const old = kept.get(made);
    if (old) {
      kept.delete(made);
      return old;
    }
    madeFrom.set(el, made);
    return el;
  });
  const wanted = new Set(items);
  for (const child of Array.from(list.children)) {
    if (owned(child) && !wanted.has(child)) {
      child.remove();
    }
  }
  const current = Array.from(list.children).filter(owned);
  const end = Array.from(list.children).find(
    (child) => !owned(child) && child.localName !== selectAll
  ) ?? null;
  const placed = /* @__PURE__ */ new Set();
  let at = 0;
  for (const el of items) {
    while (current[at] && placed.has(current[at])) {
      at++;
    }
    if (current[at] === el) {
      at++;
    } else {
      list.insertBefore(el, current[at] ?? end);
    }
    placed.add(el);
  }
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/popup.js
var popupPortal = {
  slots: ["content"],
  container: (el, part) => {
    const own = part?.slot === "content" ? part.el?.getAttribute("container") ?? null : null;
    const selector = own ?? el.getAttribute("container");
    return selector ? findContainer(el, selector) : inheritedPortal(el);
  }
};
var viewports = /* @__PURE__ */ new WeakMap();
var sheetViewports = /* @__PURE__ */ new WeakSet();
var isSheetViewport = (el) => sheetViewports.has(el);
function sheetPortal(viewportTag, slots = popupPortal.slots) {
  return {
    slots,
    container(el, part) {
      const holder = part.slot === "content" ? part.el?.parentElement : null;
      const around = holder?.closest(viewportTag);
      if (holder && around && isPartOf(around, el) && !isSheetViewport(around)) {
        return holder;
      }
      const target = popupPortal.container(el, part);
      const instance = instanceOf(el);
      if (!instance || part.slot === "viewport" || attrs(instance.part(part.slot, part.props))["data-presentation"] !== "sheet") {
        return target;
      }
      let viewport = viewports.get(el);
      if (!viewport) {
        const created2 = el.ownerDocument.createElement(viewportTag);
        created2.setAttribute(
          "data-slot",
          attrs(instance.part("viewport", {}))["data-slot"] ?? ""
        );
        new MutationObserver(
          () => created2.hasChildNodes() || created2.remove()
        ).observe(created2, {
          childList: true
        });
        viewports.set(el, created2);
        sheetViewports.add(created2);
        viewport = created2;
      }
      const container = portalTarget(target);
      const parent = container ?? el;
      if (viewport.parentNode !== parent) {
        parent.append(viewport);
      }
      passPortalOn(viewport, container);
      return viewport;
    }
  };
}
var headers = /* @__PURE__ */ new WeakMap();
function sheetInputPortal(viewportTag) {
  const sheet = sheetPortal(viewportTag);
  return {
    slots: [...sheet.slots, "input"],
    container(el, part) {
      if (part.slot !== "input") {
        return sheet.container(el, part);
      }
      const instance = instanceOf(el);
      const header = headers.get(el);
      const parent = part.el?.parentElement ?? null;
      const content = instance && present(instance.part("header", {})) && instance.api.internal.contentElement?.();
      if (!instance || !content) {
        header?.remove();
        return parent === header ? null : parent;
      }
      const target = header ?? el.ownerDocument.createElement("div");
      if (!header) {
        target.setAttribute(
          "data-slot",
          attrs(instance.part("header", {}))["data-slot"] ?? ""
        );
        headers.set(el, target);
      }
      if (target.parentElement !== content) {
        content.prepend(target);
      }
      return target;
    }
  };
}
var popupKinds = { container: "string" };
var popupApi = ["isOpen", "setOpen", "open", "close", "toggle", "getPayload", "focus"];
var popupState = {
  open: {
    get: (api) => api.isOpen(),
    set: (api, open) => api.setOpen(!!open)
  }
};
var closesOnOutsidePress = (el) => el.getAttribute("modal") !== "false";
function renderPopupTitle(el) {
  if (el.hasAttribute("as-child") || el.hasAttribute("role")) {
    return;
  }
  if (el.querySelector("h1, h2, h3, h4, h5, h6, [role=heading]")) {
    return;
  }
  el.setAttribute("role", "heading");
  el.setAttribute("aria-level", "2");
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/combobox.js
var owner = "ui-combobox";
var generated = /* @__PURE__ */ new WeakMap();
var renderedChip = /* @__PURE__ */ new WeakSet();
var automaticCreate = /* @__PURE__ */ new WeakSet();
var automaticOverflow = /* @__PURE__ */ new WeakSet();
function defineComboboxElements() {
  createParts(combobox, {
    root: {
      tag: owner,
      defaults: { loop: true, dismissible: true },
      formAssociated: true,
      display: "contents",
      kinds: popupKinds,
      // A filter function is a property; the attribute takes the named modes.
      properties: ["filter"],
      options: (el) => {
        const data = el;
        const multiple = el.hasAttribute("multiple") && el.getAttribute("multiple") !== "false";
        const start = el.getAttribute("default-value") ?? el.getAttribute("value");
        const items = data.items;
        const toValues = (keys) => valuesOf(keys, items, data.itemToValue);
        return {
          items,
          ...(typeof data.filter === "function" || data.filter === false) && {
            filter: data.filter
          },
          itemToValue: data.itemToValue,
          itemToLabel: data.itemToLabel,
          isItemEqualToValue: data.isItemEqualToValue,
          container: void 0,
          ...start !== null && {
            defaultValue: multiple ? toValues(listAttribute(start)) : toValues([start])[0]
          }
        };
      },
      state: {
        value: {
          get: (api) => api.getValue(),
          // A string names items by key, comma-separated with multiple.
          set: (api, value) => {
            if (typeof value !== "string") {
              return api.setValue(value);
            }
            const keys = api.internal.options().multiple ? listAttribute(value) : [value];
            const found2 = keys.map(
              (key) => api.internal.listbox.valueOf(key) ?? key
            );
            api.setValue(
              api.internal.options().multiple ? found2 : found2[0] ?? null
            );
          }
        },
        query: {
          get: (api) => api.getQuery(),
          set: (api, query) => api.setQuery(query ?? "")
        },
        ...popupState
      },
      api: [
        "isOpen",
        "setOpen",
        "open",
        "close",
        "toggle",
        "getValue",
        "setValue",
        "clear",
        "getQuery",
        "setQuery",
        "focus"
      ],
      // container="#id" renders the list there. As a sheet, the list sits in a
      // viewport there and the input moves into its header.
      portal: sheetInputPortal("ui-combobox-viewport"),
      // Runs again whenever `items` is set.
      render(el, { api, subscribe: subscribe2 }) {
        const target = el;
        adoptDefaultValue(el, target.items, api);
        renderChips(target, api, { force: true });
        if (target.items || generated.has(el)) {
          renderData(target, api);
        }
        return subscribe2(() => {
          renderChips(target, api);
          if (target.items || generated.has(el)) {
            renderData(target, api);
          }
        });
      }
    },
    label: { tag: "ui-combobox-label", display: "block" },
    // A wrapper, so the input stays a real input.
    input: {
      tag: "ui-combobox-input",
      display: "contents",
      target: wrappedChild("input")
    },
    trigger: {
      tag: "ui-combobox-trigger",
      display: "contents",
      target: wrappedChild("button"),
      feature: comboboxTrigger
    },
    clear: {
      tag: "ui-combobox-clear",
      display: "contents",
      target: wrappedChild("button"),
      feature: comboboxClear
    },
    content: { tag: "ui-combobox-content", kinds: popupKinds },
    list: { tag: "ui-combobox-list", display: "block" },
    item: { tag: "ui-combobox-item", display: "block", properties: ["value"] },
    "item-indicator": {
      tag: "ui-combobox-item-indicator",
      feature: comboboxItemIndicator
    },
    // An icon inside an item. Screen readers and filtering skip it.
    "item-icon": { tag: "ui-combobox-item-icon", feature: comboboxItemIcons },
    // The selected item's icon, copied from its <ui-combobox-item-icon>, like next to the input.
    "value-icon": { tag: "ui-combobox-value-icon", feature: comboboxItemIcons },
    group: { tag: "ui-combobox-group", display: "block" },
    "group-label": { tag: "ui-combobox-group-label", display: "block" },
    separator: { tag: "ui-combobox-separator", display: "block" },
    // Without content, it offers to create the text: Create “…”. Listen for `create`.
    create: {
      tag: "ui-combobox-create",
      display: "block",
      feature: comboboxCreate,
      render(el) {
        if (!el.childNodes.length) {
          automaticCreate.add(el);
        }
      },
      kinds: { text: null },
      context: (el) => ({
        onCreate: (query) => created(el, query),
        text: automaticCreate.has(el)
      })
    },
    empty: {
      tag: "ui-combobox-empty",
      feature: comboboxEmpty,
      ...stashedEmpty
    },
    status: {
      tag: "ui-combobox-status",
      display: "block",
      feature: comboboxStatus
    },
    chips: {
      tag: "ui-combobox-chips",
      feature: comboboxChips,
      display: "block"
    },
    chip: { tag: "ui-combobox-chip", feature: comboboxChips, display: "block" },
    // "+2 more" once chips don't fit on the chips' line. Rendering it turns collapsing on.
    "chips-overflow": {
      tag: "ui-combobox-chips-overflow",
      feature: comboboxChips,
      render(el) {
        if (!el.childNodes.length) {
          automaticOverflow.add(el);
        }
      },
      context: (el) => ({ text: automaticOverflow.has(el) }),
      kinds: { text: null }
    },
    // Its text, with what the input's text matched in <mark>. It holds text only.
    "item-text": {
      tag: "ui-combobox-item-text",
      feature: comboboxItemText,
      ...itemText
    },
    // Selects every item that matches, in its <ui-combobox-group> or in the whole list.
    "select-all": {
      tag: "ui-combobox-select-all",
      display: "block",
      feature: comboboxSelectAll,
      context: (el) => {
        const group = el.closest("ui-combobox-group");
        return { id: selectAllKey(group ? autoId(group) : void 0) };
      }
    },
    "chip-remove": {
      tag: "ui-combobox-chip-remove",
      feature: comboboxChips,
      display: "contents",
      target: wrappedChild("button"),
      context: (el) => ({
        value: el.closest("ui-combobox-chip")?.getAttribute("value") ?? ""
      })
    },
    arrow: {
      tag: "ui-combobox-arrow",
      display: "block",
      feature: comboboxArrow
    }
  });
}
function created(el, query) {
  let pending2;
  (findOwner(el, owner) ?? el).dispatchEvent(
    new CustomEvent("create", {
      composed: true,
      detail: {
        value: query,
        waitUntil: (promise) => pending2 = promise
      }
    })
  );
  return pending2;
}
var renderedChips = /* @__PURE__ */ new WeakMap();
function renderChips(el, api, { force = false, settled = false } = {}) {
  const chips = el.querySelector("ui-combobox-chips");
  if (!chips) {
    return;
  }
  const all = Array.from(
    chips.querySelectorAll("ui-combobox-chip")
  );
  if (all.some((chip) => !renderedChip.has(chip))) {
    for (const chip of all) {
      if (renderedChip.has(chip)) {
        chip.remove();
      }
    }
    renderedChips.delete(chips);
    return;
  }
  const children = all.filter((chip) => chip.parentElement === chips);
  const value = api.getValue();
  const { selection } = api.internal;
  const values = selection.values();
  const labels = values.map((selected) => api.internal.labelOf(selected));
  const last = renderedChips.get(chips);
  const joined = labels.join("\n");
  if (!force && last && last.value === value && last.labels === joined) {
    return;
  }
  const keys = selection.keys();
  const kept = new Set(keys);
  const existing = new Map(
    children.map((chip) => [chip.getAttribute("value"), chip])
  );
  if (!settled && keys.some((key) => !existing.has(key))) {
    return void queueMicrotask(
      () => renderChips(el, api, { force, settled: true })
    );
  }
  renderedChips.set(chips, { value, labels: joined });
  for (const [key, chip] of existing) {
    if (!kept.has(key ?? "")) {
      chip.remove();
    }
  }
  const input2 = chips.querySelector(":scope > ui-combobox-chips-overflow") ?? chips.querySelector("ui-combobox-input");
  for (const [index, key] of keys.entries()) {
    let chip = existing.get(key);
    if (!chip) {
      chip = copy(templateOf(el), "ui-combobox-chip");
      renderedChip.add(chip);
      chip.setAttribute("value", key);
      if (!chip.querySelector(":scope > ui-combobox-chip-remove")) {
        const remove = element("ui-combobox-chip-remove");
        remove.append(element("button", { type: "button" }, "\xD7"));
        chip.append(remove);
      }
      chip.prepend(document.createTextNode(""));
    }
    const label = labels[index];
    const text = chip.firstChild;
    if (text?.nodeType === Node.TEXT_NODE && text.textContent !== label) {
      text.textContent = label;
    }
    chip.querySelector(":scope > ui-combobox-chip-remove > button")?.setAttribute("aria-label", `Remove ${label}`);
    chips.insertBefore(chip, input2);
  }
}
var generatedItems = /* @__PURE__ */ new WeakSet();
var markupLists = /* @__PURE__ */ new WeakMap();
var rendered = /* @__PURE__ */ new WeakMap();
function renderData(el, api) {
  const { items } = el;
  const content = generated.get(el);
  if (!items) {
    content?.remove();
    generated.delete(el);
    return;
  }
  const visible = api.internal.listbox.visibleData()?.list ?? items;
  const toKey = api.internal.keyOf;
  const markup = [
    ...el.querySelectorAll("ui-combobox-content, ui-combobox-list")
  ].find(
    (found2) => !content?.contains(found2) && found2.closest("ui-combobox") === el
  );
  if (markup && !markupLists.has(el)) {
    markupLists.set(
      el,
      markup.localName === "ui-combobox-list" ? markup : markup.querySelector("ui-combobox-list")
    );
  }
  const list = markupLists.has(el) ? markupLists.get(el) ?? null : content?.querySelector("ui-combobox-list") ?? null;
  if (markupLists.has(el) && !list) {
    return;
  }
  if (list) {
    if (!markup && !content && !list.isConnected) {
      return;
    }
    const own = Array.from(list.querySelectorAll("ui-combobox-item")).some(
      (item) => !generatedItems.has(item)
    );
    if (own) {
      for (const child of Array.from(list.children)) {
        if (generatedItems.has(child)) {
          child.remove();
        }
      }
      rendered.delete(list);
      return;
    }
    if (rendered.get(list) === visible) {
      return;
    }
    rendered.set(list, visible);
    const fresh2 = renderListItems("ui-combobox", visible, toKey, templateOf(el));
    for (const item of fresh2) {
      generatedItems.add(item);
      item.querySelectorAll("ui-combobox-item").forEach((nested) => generatedItems.add(nested));
    }
    placeItems(
      list,
      fresh2,
      (child) => generatedItems.has(child),
      "ui-combobox-select-all"
    );
    return;
  }
  const template = templateOf(el);
  const created2 = copy(template, "ui-combobox-content", false);
  const fresh = copy(template, "ui-combobox-list", false);
  created2.append(fresh);
  generated.set(el, created2);
  el.append(created2);
  renderData(el, api);
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/entries/combobox.js
defineComboboxElements();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/dialog/dialog-api.js
init_keyboard();
init_env();
var dialogLayers = /* @__PURE__ */ new WeakMap();
var contents = /* @__PURE__ */ new WeakSet();
function ownsKey(el, event) {
  for (let node = event.target; node; node = node.parentElement) {
    if (contents.has(node)) {
      return node === el;
    }
  }
  return false;
}
var closesWhilePending = ["imperative", "action", "parent-close"];
function dialogRefusal(reason, policy) {
  const dismissal = isDismissal(reason);
  const refused = policy.pending && !closesWhilePending.includes(reason) || dismissal && (!policy.dismissible || reason === "outside-press" && !policy.outsidePress);
  if (!refused) {
    return void 0;
  }
  return dismissal && !(reason === "outside-press" && policy.beside) ? "attempt" : "silent";
}
function resolveElements(list) {
  if (!list || !isBrowser) {
    return [];
  }
  if (typeof list === "function") {
    return list();
  }
  return list.flatMap(
    (item) => typeof item === "string" ? Array.from(document.querySelectorAll(item)) : [item]
  );
}
function dialogApiBody(context2, alert, extra = {}) {
  const { store, element: element2 } = context2;
  const options = context2.options;
  announcePending(context2, () => store.get().pending !== null);
  const modal = () => store.get().modal;
  let session = 0;
  const closesOnOutsidePress2 = () => !alert && (options().closeOnOutsidePress ?? modal() !== false);
  let parent;
  const children = /* @__PURE__ */ new Set();
  function restack() {
    const stack = children.size ? Math.max(...[...children].map((child) => child.stack() + 1)) : 0;
    if (stack === store.get().stack) {
      return;
    }
    store.set({ stack });
    parent?.add(nesting);
  }
  const nesting = {
    close: (reason) => control.hide({ reason }),
    stack: () => store.get().stack,
    add(child) {
      children.add(child);
      restack();
    },
    remove(child) {
      children.delete(child);
      restack();
    }
  };
  const popup = createPopup(
    context2,
    {
      // A modal dialog wraps Tab, pauses the page's shortcuts and blocks the
      // page, its trigger included. A non-modal one is part of the page, and
      // focus leaving doesn't close it. Either stays open whatever has focus.
      preset: extra.preset ?? alertDialogPreset,
      role: alert ? "alertdialog" : "dialog",
      rules: (core) => ({
        persistent: () => resolveElements(options().persistentElements),
        // A non-modal dialog closes on Escape only while focus is inside it.
        takesEscape: () => modal() !== false || !!core.popup.element()?.contains(activeElement()),
        onEscape(event) {
          core.control.hide({ reason: "escape-key", event });
        },
        onShow(layer) {
          dialogLayers.set(layer, nesting);
          parent = void 0;
          for (let up = layer.parent; up && !parent; up = up.parent) {
            parent = dialogLayers.get(up);
          }
          parent?.add(nesting);
          store.set({ nested: !!parent });
          const cleanup = extra.onShow?.(layer);
          return () => {
            cleanup?.();
            dialogLayers.delete(layer);
          };
        },
        onOpenChange(open) {
          extra.onOpenChange?.(open);
          if (open) {
            if (isBrowser) {
              const doc = core.triggerElement()?.ownerDocument ?? document;
              if (modal() === true) {
                measureScrollerEarly(doc);
              }
              measureViewportEarly(doc.defaultView);
            }
            return;
          }
          session++;
          store.set({ pending: null });
          for (const child of [...children]) {
            child.close("parent-close");
          }
          parent?.remove(nesting);
          parent = void 0;
        },
        // Close parts' errors are from the last time it was open.
        open(_, open) {
          store.set({ errors: {} });
          open();
        },
        // How Dialog refuses a close, before any rule hears it.
        refusal: (reason) => dialogRefusal(reason, {
          dismissible: options().dismissible !== false,
          outsidePress: closesOnOutsidePress2(),
          pending: store.get().pending !== null,
          beside: modal() !== true && !alert
        }),
        refused: (reason) => extra.onRefuse?.(reason),
        dismiss(reason, details) {
          if (!extra.intercept?.(reason, details.event)) {
            core.control.hide({ reason, ...details });
          }
        },
        // `"auto"` focuses an autofocused element first, and an alert dialog its
        // least destructive action, before the first focusable element.
        preferredFocus() {
          const content = core.popup.element();
          const auto = content?.querySelector(
            "[autofocus], [data-autofocus]"
          );
          if (auto && isTabbable(auto)) {
            return auto;
          }
          if (alert) {
            return elements(context2, "close").find(({ el }) => isTabbable(el))?.el;
          }
        },
        bind: extra.bind
      })
    }
  );
  const { control } = popup.internal;
  function closePress(key, props, event) {
    if (!store.get().open || store.get().pending !== null) {
      return;
    }
    const action = props.action;
    if (!action) {
      return control.hide({
        reason: "close-press",
        event,
        returnValue: props.value
      });
    }
    const { [key]: _, ...errors } = store.get().errors;
    store.set({ errors });
    const source = changeSource("action", event);
    let waited = false;
    const started = session;
    runAction((details) => action(event, details), source, {
      pending(pending2) {
        if (started !== session) {
          return;
        }
        waited = true;
        store.set({ pending: pending2 ? key : null });
        log(context2, "pending", pending2, { reason: "action", source });
      },
      done() {
        if (started !== session) {
          return;
        }
        control.hide({
          reason: "action",
          event: waited ? void 0 : event,
          returnValue: props.value
        });
      },
      failed: (error) => {
        if (started !== session) {
          return;
        }
        store.set({ errors: { ...store.get().errors, [key]: error } });
        log(context2, "error", error, { reason: "action", source });
      }
    });
  }
  function shortcutPress(key, event) {
    const props = context2.props("trigger", key) ?? {};
    if (props.disabled) {
      return;
    }
    if (store.get().open) {
      return control.hide({ reason: "shortcut", event });
    }
    control.show({
      event,
      by: "keyboard",
      reason: "shortcut",
      trigger: key,
      payload: props.payload
    });
  }
  return {
    ...popup,
    // Internal. Used by slots and adapters.
    internal: Object.assign(popup.internal, {
      options,
      show: control.show,
      hide: control.hide,
      takeOver: control.takeOver,
      alert,
      // Where focus goes on open, for a drawer, which binds its content itself.
      initialFocus: () => {
        const { press: press2, popup: layer, contentProps, rules: rules2 } = popup.internal;
        return press2.initialFocus(
          layer.element(),
          contentProps().initialFocus,
          rules2?.preferredFocus
        );
      },
      chosenFocus: () => (popup.internal.contentProps().initialFocus ?? "auto") !== "auto",
      closePress,
      shortcutPress,
      // The shortcut of the trigger an element sits in or beside.
      shortcutOf: (el) => shortcutOf(context2, "trigger", el, { beside: true }),
      backdropElement: () => element2("backdrop")
    })
  };
}
var dialogApi = dialogApiBody;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/dialog/dialog-parts.js
init_keyboard();
function dialogSlots(slot, {
  name,
  alert = false,
  around
}) {
  const trigger = popupTrigger(slot);
  return {
    // A popup trigger whose `shortcut` presses it. A modal dialog's trigger
    // is inert while it's open, and "collapsed" once it closes says nothing
    // useful, so it leaves `aria-expanded` out. A non-modal one keeps it, and
    // so does one that only traps focus, since the page still takes presses.
    trigger: slot({
      props: {
        id: "id",
        disabled: "boolean",
        focusableWhenDisabled: "boolean",
        payload: "value",
        shortcut: "string"
      },
      state: trigger.state,
      attrs: (state, part) => ({
        ...popupTriggerAttrs(
          state,
          part.id,
          "dialog",
          part.key,
          state.trigger === null ? firstAsleep(part, "trigger") ?? part.api.internal.firstTrigger() : void 0
        ),
        "aria-haspopup": "dialog",
        type: "button",
        ...disabledTriggerAttrs(part.props),
        ...state.modal === true && { "aria-expanded": void 0 },
        "aria-keyshortcuts": part.props.shortcut ? ariaKeyshortcuts(part.props.shortcut, state.apple) : void 0
      }),
      on: { keydown: trigger.on.keydown },
      press: trigger.press,
      asleep(el, part) {
        const { key, id, store } = part;
        if (dev) {
          checkName(el, "The trigger", { component: name, id });
        }
        styleReset.prepareClient(name, "content");
        trackInput();
        bindButtonElement(el);
        const unbind = bindTrigger(
          store,
          key,
          (leaving) => nextAsleep(part, "trigger", leaving)
        );
        if (store.get().trigger === key && !el.hasAttribute("id")) {
          el.id = `${id}-trigger`;
        }
        const offShortcut = bindPartShortcut(
          () => part.props.shortcut,
          (event) => awake(part).internal.shortcutPress(key, event),
          { layer: el },
          (listener) => onProps(part, listener),
          store
        );
        return () => {
          offShortcut();
          unbind();
        };
      }
    }),
    backdrop: slot({
      state: (state) => ({
        open: state.open,
        nested: state.nested,
        nestedOpen: state.stack > 0
      }),
      // Kept mounted with the content, so both show together.
      present: (state, part) => state.mounted || !!(propsAsleep(part, "content") ?? part.api.internal.contentProps()).keepMounted || !!around?.(part)?.keepMounted,
      role: "presentation",
      attrs: (state) => ({
        ...popupShownAttrs(state),
        "data-nested": state.nested ? "" : void 0,
        "data-nested-open": state.stack > 0 ? "" : void 0
      }),
      bind(el, { api }) {
        api.internal.preset.resetStyles?.bind(el);
        return api.internal.popup.backdrop(el);
      }
    }),
    content: slot({
      props: {
        container: "value",
        initialFocus: "string",
        finalFocus: "string",
        keepMounted: "boolean",
        inline: "boolean"
      },
      connect: registerPopupElement,
      role: alert ? "alertdialog" : "dialog",
      state: (state) => ({
        open: state.open,
        modal: state.modal,
        nested: state.nested,
        nestedOpen: state.stack > 0,
        stack: state.stack,
        payload: state.payload,
        pending: state.pending !== null,
        presentation: state.presentation
      }),
      // A viewport around it keeps it mounted too, so one `keepMounted` does.
      present: (state, part) => state.mounted || !!part.props.keepMounted || !!around?.(part)?.keepMounted,
      attrs: (state, part, { id, api } = part) => ({
        ...popupContentAttrs(state, id),
        "data-viewport": around?.(part) ? "" : void 0,
        ...api.internal.triggerName?.contentAttrs(state, id),
        "aria-describedby": state.described ? `${id}-description` : void 0,
        "data-nested": state.nested ? "" : void 0,
        "data-nested-open": state.stack > 0 ? "" : void 0,
        // Only a dialog presents, so only a dialog says how.
        "data-presentation": api.internal.presentation && state.presentation
      }),
      on: {
        keydown(event, { api, el }) {
          if (ownsKey(el, event)) {
            api.internal.popup.keydown(event);
          }
        }
      },
      bind(el, part) {
        const { api, store, id, key } = part;
        const stack = () => el.style.setProperty("--dialog-stack", String(store.get().stack));
        stack();
        const offStack = store.subscribe(stack);
        if (dev && part.props.container != null && around?.(part)) {
          warn(
            "The content sits in a viewport, which renders where the root's `container` says, so its own `container` does nothing. Pass `container` to the root.",
            { component: name, id }
          );
        }
        if (dev && el.parentElement?.closest("form")) {
          warn(
            "The content renders inside a form, so its fields belong to that form and Enter in one can submit it. Pass `container` to render it elsewhere.",
            { component: name, id }
          );
        }
        contents.add(el);
        const unbind = bindPopupContent(el, api.internal, key, part);
        settleFlag(store, "titled");
        const offKeyboard = store.get().presentation === "sheet" ? void 0 : trackKeyboard(el);
        return () => {
          offStack();
          offKeyboard?.();
          unbind();
          contents.delete(el);
          el.style.removeProperty("--dialog-stack");
        };
      }
    }),
    title: popupTitle(slot),
    description: popupDescription(slot),
    close: slot({
      props: { id: "id", value: "string", action: "action" },
      state: (state, { key }) => ({
        pending: state.pending === key,
        error: state.errors[key]
      }),
      attrs: (state, { key }) => {
        const blocked = state.pending !== null && state.pending !== key;
        return {
          type: "button",
          "data-pending": state.pending === key ? "" : void 0,
          "aria-busy": state.pending === key ? "true" : void 0,
          // Presses on every Close part do nothing while one is pending. Not the
          // native attribute, which would drop focus.
          "aria-disabled": state.pending !== null ? "true" : void 0,
          "data-disabled": blocked ? "" : void 0
        };
      },
      press: ({ api, key, props }, event) => api.internal.closePress(key, props, event)
    }),
    // Without keys of its own, it shows the shortcut of the trigger it sits in.
    shortcut: shortcutSlot(
      slot,
      (_state, el, part) => el && part && shortcutOf(part, "trigger", el, { beside: true })
    )
  };
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/dialog/dialog-primitive.js
function defineDialog(name, alert, options, extension) {
  return definePrimitive({
    name,
    // Spread from the shared and own schemas, which TypeScript can't check
    // against `Options` while it's generic. Each half `satisfies` its type.
    options: {
      container: "value",
      open: "boolean",
      defaultOpen: "boolean",
      onOpenChangeComplete: "callback",
      dismissible: "boolean",
      onDismissAttempt: "callback",
      persistentElements: "list",
      pendingAnnouncement: "string",
      ...options
    },
    state: (options2) => ({
      open: options2.defaultOpen ?? false,
      mounted: options2.open ?? options2.defaultOpen ?? false,
      // Unknown until the parts bind: the server names an open dialog by its title.
      titled: null,
      described: false,
      trigger: null,
      payload: void 0,
      modal: true,
      nested: false,
      stack: 0,
      pending: null,
      errors: {},
      apple: initialApple(),
      presentation: "dialog"
    }),
    // A dialog that may present as a sheet sets that up as it mounts.
    asleep: (options2) => options2.open === void 0 && !options2.defaultOpen && !options2.controller && !options2.presentation,
    sync: (options2) => ({
      ...options2.open !== void 0 && { open: options2.open },
      // An alert dialog is always modal.
      modal: alert ? true : options2.modal ?? true
    }),
    api: (context2) => dialogApi(
      context2,
      alert,
      extension?.rules(context2.store, context2.options)
    ),
    // Without an extension there are no extra parts, and spreading undefined adds none.
    slots: (slot) => ({
      ...dialogSlots(slot, { name, alert, around: extension?.around }),
      ...extension?.slots(slot)
    }),
    agent: { actions: ["setOpen"] }
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/dialog/dialog.js
function placedViewport(el, part) {
  for (const other of partsOf(part)) {
    if (other.slot === "viewport" && other.props.placed) {
      const slot = el.getAttribute("data-slot")?.replace(/content$/, "viewport");
      return el.parentElement?.closest(`[data-slot="${slot}"]`);
    }
  }
}
function viewportAround(view2) {
  const asleep = propsAsleep(view2, "viewport");
  if (asleep) {
    return asleep.placed ? asleep : void 0;
  }
  for (const other of view2.api.internal.parts()) {
    if (other.slot === "viewport" && other.props.placed) {
      return other.props;
    }
  }
}
var presentable = {
  rules() {
    let sheet;
    return {
      preset: dialogPreset,
      bind: (el, part) => ({
        onSheet: (next2) => sheet = next2,
        host: () => (part && placedViewport(el, part)) ?? void 0
      }),
      onRefuse: () => sheet?.nudge()
    };
  },
  around: viewportAround,
  // The content renders a viewport around itself only as a sheet. One the app
  // placed renders with the content, and goes into the top layer in its stead.
  slots: (slot) => ({
    viewport: slot({
      props: { placed: "boolean", keepMounted: "boolean" },
      present: (state, { props }) => props.placed ? state.mounted || !!props.keepMounted : state.presentation === "sheet",
      state: (state) => ({
        open: state.open,
        presentation: state.presentation
      }),
      attrs: (state, { props }) => props.placed ? {
        hidden: state.mounted ? void 0 : "",
        ...openAttrs(state.open),
        "data-presentation": state.presentation
      } : {},
      bind: (el, { api, props }) => props.placed ? api.internal.preset.resetStyles?.bind(el) : void 0
    })
  })
};
var dialogPrimitive = /* @__PURE__ */ defineDialog(
  "dialog",
  false,
  {
    onOpenChange: "callback",
    onPayloadChange: "callback",
    modal: modalAttribute,
    closeOnOutsidePress: "boolean",
    presentation: "string",
    controller: "value"
  },
  presentable
);
var dialog = dialogPrimitive;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/dialog.js
var portalSlots = ["backdrop", "content"];
var ownerOptions = () => ({ container: void 0 });
function defineDialogParts(primitive, owner2) {
  definePart(primitive, "trigger", {
    tag: `${owner2}-trigger`,
    display: "contents",
    target: wrappedButton
  });
  definePart(primitive, "close", {
    tag: `${owner2}-close`,
    display: "contents",
    target: wrappedButton,
    context: (el) => el.hasAttribute("action") ? { action: actionOf(el) } : {}
  });
  definePart(primitive, "shortcut", {
    tag: `${owner2}-shortcut`,
    context: (el) => ({
      shortcut: el.closest(`${owner2}-trigger`)?.getAttribute("shortcut") ?? void 0
    })
  });
  definePart(primitive, "backdrop", `${owner2}-backdrop`);
  definePart(primitive, "content", {
    tag: `${owner2}-content`,
    kinds: popupKinds
  });
  definePart(primitive, "title", {
    tag: `${owner2}-title`,
    display: "block",
    render: renderPopupTitle
  });
  definePart(primitive, "description", {
    tag: `${owner2}-description`,
    display: "block",
    // A paragraph, like the p other frameworks render.
    render(el) {
      if (!el.hasAttribute("as-child") && !el.hasAttribute("role")) {
        el.setAttribute("role", "paragraph");
      }
    }
  });
}
function defineDialogElements() {
  createParts(dialog, {
    root: {
      tag: "ui-dialog",
      display: "contents",
      kinds: popupKinds,
      defaults: {
        modal: true,
        dismissible: true,
        closeOnOutsidePress: closesOnOutsidePress
      },
      // Selectors of elements that stay usable while it's modal, as a property too.
      properties: ["persistentElements"],
      options: ownerOptions,
      state: popupState,
      api: popupApi,
      portal: sheetPortal("ui-dialog-viewport", [...portalSlots, "viewport"])
    }
  });
  definePart(dialog, "viewport", {
    tag: "ui-dialog-viewport",
    kinds: { placed: null },
    context: (el) => ({ placed: !isSheetViewport(el) }),
    // A sheet's own viewport may sit in a container, away from its dialog.
    alone(_, viewport) {
      if (!isSheetViewport(viewport)) {
        warn("<ui-dialog-viewport> must be inside ui-dialog.");
      }
    }
  });
  if (typeof document !== "undefined") {
    setDisplay("ui-dialog-content[data-viewport]", "block");
  }
  defineDialogParts(dialog, "ui-dialog");
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/entries/dialog.js
defineDialogElements();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/input/input.js
init_events();

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/foundation/forms/text-field.js
init_events();
var textFields = /* @__PURE__ */ new WeakMap();
var initialText = (options) => {
  const value = options.value ?? options.defaultValue ?? "";
  return { value, filled: value !== "" };
};
var syncText = (options) => options.value === void 0 ? {} : { value: options.value, filled: options.value !== "" };
function textFieldApi({
  store,
  options,
  element: element2
}, change, slot) {
  const control = () => element2(slot);
  const isControlled = () => options().value !== void 0;
  let writing2 = false;
  const read = (value) => store.set({ value, filled: value !== "" });
  function write(value, reason, event) {
    const el = control();
    if (el?.type === "file" && value !== "") {
      return false;
    }
    if (!change("value", value, { reason, event })) {
      return false;
    }
    if (!isControlled()) {
      read(value);
    }
    if (!el || el.value === value) {
      return true;
    }
    writing2 = true;
    writeValue(el, value, { asUser: true });
    writing2 = false;
    return true;
  }
  function typed(el, event) {
    if (writing2) {
      return;
    }
    const previous = store.get().value;
    const next2 = el.value;
    if (next2 === previous) {
      return;
    }
    if (change("value", next2, { reason: "input-change", event })) {
      if (!isControlled()) {
        read(next2);
      }
      return;
    }
    if (event.isComposing) {
      return;
    }
    const { selectionStart } = el;
    el.value = previous;
    if (selectionStart !== null) {
      const caret = Math.max(
        0,
        selectionStart - (next2.length - previous.length)
      );
      el.setSelectionRange(caret, caret);
    }
  }
  const api = {
    getValue: () => store.get().value,
    setValue: (value, {
      reason = "imperative",
      event
    } = {}) => write(value, reason, event),
    clear: ({
      reason = "imperative",
      event
    } = {}) => write("", reason, event),
    focus: () => control()?.focus(),
    internal: {
      control,
      clearPress: (event) => write("", "clear-press", event),
      bind(el) {
        textFields.set(el, api);
        if (!isControlled()) {
          if (el.value === "" && el.defaultValue === "") {
            writeValue(el, store.get().value);
          }
          read(el.value);
        }
        const cleanups = [
          // Typing goes through `change` below, and resets through the reset listener.
          watchValue(el, (source) => {
            if (source === "write" && !isControlled()) {
              read(el.value);
            }
          }),
          // Bound on the element, so it runs before frameworks hear the event at their root.
          on(el, "input", (event) => typed(el, event)),
          // Browsers differ on whether an `input` follows the end of a composition.
          on(el, "compositionend", (event) => typed(el, event)),
          // A reset puts the default back, unless the change is canceled. The
          // browser restores the element's own default, which React moves with
          // a controlled input's value, so `defaultValue` wins when it's set.
          watchDocumentReset(el, () => {
            const target = options().defaultValue ?? el.value;
            const show = (value) => {
              if (el.value !== value) {
                el.value = value;
              }
            };
            if (target === store.get().value) {
              show(target);
              return;
            }
            if (!change("value", target, { reason: "reset" })) {
              show(store.get().value);
            } else if (!isControlled()) {
              show(target);
              read(target);
            }
          })
        ];
        return () => {
          textFields.delete(el);
          cleanups.forEach((cleanup) => cleanup());
        };
      }
    }
  };
  return api;
}
function focusFromSurroundings(event, container, field) {
  const target = event?.target;
  if (!(target instanceof Element) || !target.isConnected || !container || !field) {
    return;
  }
  const interactive = target.closest(
    "button, a[href], input, textarea, select, label, [tabindex]"
  );
  if (interactive && container.contains(interactive)) {
    return;
  }
  field.focus();
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+core@0.1.0-beta.25_patch_hash=5fd6b36df04a2a8f5a7a541763c422f9edf93dcd279adb06e7695ea2fa9afd02/node_modules/@ui-sdk/core/dist/components/input/input.js
init_env();
function textState(state, props) {
  return {
    filled: state.filled,
    disabled: !!props.disabled,
    readOnly: !!props.readOnly,
    required: !!props.required
  };
}
function textAttrs(state, props) {
  return {
    "data-filled": state.filled ? "" : void 0,
    "data-disabled": props.disabled ? "" : void 0,
    "data-readonly": props.readOnly ? "" : void 0,
    "data-required": props.required ? "" : void 0
  };
}
var inputPrimitive = /* @__PURE__ */ definePrimitive({
  name: "input",
  options: {
    value: "string",
    defaultValue: "string",
    onValueChange: "callback",
    controller: "value"
  },
  state: (options) => initialText(options),
  live: ["value"],
  formField: true,
  sync: syncText,
  api: (context2) => textFieldApi(context2, createChange(context2), "root"),
  slots: (slot) => ({
    root: slot({
      props: { disabled: "boolean", readOnly: "boolean", required: "boolean" },
      state: (state, { props }) => textState(state, props),
      attrs: (state, { props }) => textAttrs(state, props),
      bind: (el, { api }) => api.internal.bind(el)
    })
  }),
  agent: { actions: ["setValue", "clear"] }
});
var input = inputPrimitive;
function fitContent(el) {
  if (cssSupports("field-sizing", "content")) {
    el.style.setProperty("field-sizing", "content");
    return () => el.style.removeProperty("field-sizing");
  }
  let width = -1;
  const fit = () => {
    el.style.height = "auto";
    const borders = el.offsetHeight - el.clientHeight;
    el.style.height = `${el.scrollHeight + borders}px`;
  };
  fit();
  const unwatch = watchValue(el, fit);
  const observer = typeof ResizeObserver === "undefined" ? void 0 : new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) {
      return;
    }
    width = entry.contentRect.width;
    fit();
  });
  observer?.observe(el);
  return () => {
    unwatch();
    observer?.disconnect();
    el.style.removeProperty("height");
  };
}
var textareaPrimitive = /* @__PURE__ */ definePrimitive({
  name: "textarea",
  options: {
    value: "string",
    defaultValue: "string",
    onValueChange: "callback",
    controller: "value",
    autoResize: "boolean",
    onSubmit: "callback",
    submitShortcut: "string"
  },
  // `autoResize` is state, so turning it on or off after mount reaches the bound root.
  state: (options) => ({
    ...initialText(options),
    autoResize: !!options.autoResize
  }),
  live: ["value"],
  formField: true,
  sync: (options) => ({
    ...syncText(options),
    autoResize: !!options.autoResize
  }),
  api: (context2) => {
    const field = textFieldApi(context2, createChange(context2), "root");
    const { options, store, element: element2 } = context2;
    function submitKey(event) {
      const shortcut = options().submitShortcut;
      if (!shortcut || event.key !== "Enter") {
        return;
      }
      const mod = isApple() ? event.metaKey : event.ctrlKey;
      const submits = shortcut === "enter" ? !event.shiftKey && !mod && !event.altKey : mod && !event.shiftKey;
      if (!submits) {
        return;
      }
      const { onSubmit } = options();
      const form = element2("root")?.form;
      if (!onSubmit && !form) {
        return;
      }
      event.preventDefault();
      if (onSubmit) {
        onSubmit(store.get().value, { event });
      } else {
        form?.requestSubmit();
      }
    }
    return { ...field, internal: { ...field.internal, submitKey } };
  },
  slots: (slot) => ({
    root: slot({
      props: { disabled: "boolean", readOnly: "boolean", required: "boolean" },
      state: (state, { props }) => textState(state, props),
      attrs: (state, { props }) => textAttrs(state, props),
      on: { keydown: (event, { api }) => api.internal.submitKey(event) },
      bind: (el, { api, store }) => {
        const unbind = api.internal.bind(el);
        let unfit;
        const follow = () => {
          const { autoResize } = store.get();
          if (autoResize && !unfit) {
            unfit = fitContent(el);
          } else if (!autoResize && unfit) {
            unfit();
            unfit = void 0;
          }
        };
        follow();
        const unfollow = store.subscribe(follow);
        return () => {
          unbind();
          unfollow();
          unfit?.();
        };
      }
    })
  }),
  agent: { actions: ["setValue", "clear"] }
});
var textarea = textareaPrimitive;
var fieldSelector = 'input:not([type="hidden"]), textarea';
function groupAttrs(state) {
  return {
    "data-filled": state.filled ? "" : void 0,
    "data-disabled": state.disabled ? "" : void 0,
    "data-readonly": state.readOnly ? "" : void 0
  };
}
var inputGroupPrimitive = /* @__PURE__ */ definePrimitive({
  // Its parts are `input-group` and `input-clear`.
  name: "input",
  state: (_options) => ({
    filled: false,
    disabled: false,
    readOnly: false
  }),
  api: ({ store, element: element2 }) => {
    inputSource();
    const control = () => element2("group")?.querySelector(fieldSelector) ?? void 0;
    function clear(event) {
      const el = control();
      if (!el || store.get().disabled || store.get().readOnly) {
        return;
      }
      const field = textFields.get(el);
      if (field) {
        field.internal.clearPress(event);
      } else {
        writeValue(el, "", { asUser: true });
      }
      el.focus();
    }
    return {
      control,
      clear,
      internal: {
        // Sets the state the group shows, like the docs' attribute tables do without a field.
        update: (state) => store.set(state),
        // Escape empties a filled field that has a Clear part, like a native
        // search field, and a dialog around it stays open until it's empty.
        escapeKey(event) {
          const { filled, disabled, readOnly } = store.get();
          if (event.key !== "Escape" || event.defaultPrevented || isComposing(event) || event.target !== control() || !element2("clear") || !filled || disabled || readOnly) {
            return;
          }
          event.preventDefault();
          clear(event);
        }
      }
    };
  },
  slots: (slot) => ({
    group: slot({
      state: (state) => state,
      attrs: (state) => groupAttrs(state),
      // Presses on the group's own text and icons focus the field, like a label would.
      press: ({ api, el }, event) => focusFromSurroundings(event, el, api.control()),
      on: { keydown: (event, { api }) => api.internal.escapeKey(event) },
      bind: (el, { store, api }) => {
        let field;
        let fieldsetDisabled2 = false;
        let cleanups = [];
        let active2 = true;
        const update = () => {
          if (!field || !active2) {
            return;
          }
          store.set({
            filled: field.value !== "",
            disabled: field.disabled || fieldsetDisabled2,
            readOnly: field.readOnly
          });
        };
        const find = () => {
          if (!active2) {
            return;
          }
          const next2 = api.control();
          if (next2 === field) {
            return;
          }
          cleanups.forEach((cleanup) => cleanup());
          cleanups = [];
          field = next2;
          if (!field) {
            return;
          }
          const observer = new MutationObserver(update);
          observer.observe(field, { attributeFilter: ["disabled", "readonly"] });
          cleanups = [
            // Typing reaches the group as the event bubbles, after the field
            // took it in, or in a task if the app stopped it. Sooner, a
            // framework renders in between and writes the field's old value back.
            watchValue(
              field,
              (source) => source === "input" ? setTimeout(update) : update()
            ),
            on(el, "input", update),
            watchFieldsets(field, (disabled) => {
              fieldsetDisabled2 = disabled;
              update();
            }),
            () => observer.disconnect()
          ];
          update();
        };
        find();
        if (!field) {
          queueMicrotask(find);
        }
        const children = new MutationObserver(find);
        children.observe(el, { childList: true, subtree: true });
        return () => {
          active2 = false;
          children.disconnect();
          cleanups.forEach((cleanup) => cleanup());
        };
      }
    }),
    // Shown while the field has text it can clear.
    clear: slot({
      present: (state) => state.filled && !state.disabled && !state.readOnly,
      state: (state) => state,
      attrs: (state) => ({ type: "button", ...groupAttrs(state) }),
      press: ({ api }, event) => api.clear(event)
    })
  }),
  // The Input inside is the component an agent reads and clears.
  agent: { shown: () => false }
});
var inputGroup = inputGroupPrimitive;

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/input.js
var textApi = [
  "getValue",
  "setValue",
  "clear",
  "focus"
];
var textState2 = {
  value: {
    get: (api) => api.getValue(),
    set: (api, value) => api.setValue(value ?? "")
  }
};
var controlProps = {
  attributes: ["disabled", "readonly", "required"],
  read: (el) => {
    const field = el;
    return {
      disabled: field.disabled,
      readOnly: field.readOnly,
      required: field.required
    };
  }
};
function defineInputElements() {
  createParts(input, {
    root: {
      tag: "ui-input",
      display: "contents",
      children: { root: (el) => el.querySelector(":scope > input") },
      childProps: controlProps,
      state: textState2,
      api: textApi
    }
  });
  createParts(textarea, {
    root: {
      tag: "ui-textarea",
      display: "contents",
      children: { root: (el) => el.querySelector(":scope > textarea") },
      childProps: controlProps,
      // The submit shortcut submits the form the textarea is in, so a form's own
      // submit event hears it. A bubbling "submit" event would reach the form too.
      silent: ["onSubmit"],
      state: textState2,
      api: textApi
    }
  });
}
function defineInputGroupElements() {
  createParts(inputGroup, {
    root: { tag: "ui-input-group", self: "group", display: "block" },
    clear: {
      tag: "ui-input-clear",
      display: "contents",
      target: wrappedChild("button")
    }
  });
}

// ../../../../components/ui-sdk/node_modules/.pnpm/@ui-sdk+web@0.1.0-beta.25_patch_hash=6fa1c6fd70ac2a301e7168ff06bc5aec8e7c94b188a025db18_ee0ca4a11a9225ae70c4b77bf9b60b87/node_modules/@ui-sdk/web/dist/entries/input.js
defineInputElements();
defineInputGroupElements();

// host.js
function mount(screen, { store, signal }) {
  const city = screen.querySelector("#city-picker");
  const search = screen.querySelector("#search-input");
  const bridge = (selector, value) => {
    const input2 = screen.querySelector(selector);
    input2.value = value;
    input2.dispatchEvent(new Event("change", { bubbles: true }));
  };
  for (const [component, selector] of [[city, "#city-commit"], [search, "#query-commit"]]) {
    component.addEventListener("valuechange", (event) => {
      const value = event.detail.value ?? "";
      queueMicrotask(() => {
        if (!signal.aborted && !event.defaultPrevented) bridge(selector, value);
      });
    }, { signal });
  }
  const sync = () => {
    const row = store.answer("preferences")?.[0];
    if (!row) throw Error("Missing preferences");
    if (search.value !== row.query) search.value = row.query;
    if ((city.value ?? "") !== row.city) city.value = row.city || null;
  };
  const stop = store.subscribe("preferences", sync, {});
  sync();
  return () => {
    stop();
    for (const el of screen.querySelectorAll("ui-dialog,ui-combobox")) el.open = false;
  };
}
export {
  mount as default
};
