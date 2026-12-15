const sources = "[shortcut],[data-sdk-shortcut]";
const hintSelector = "ui-dialog-trigger[data-sdk-shortcut] > button > ui-dialog-shortcut,ui-command-item[data-sdk-shortcut] > ui-command-shortcut";
const modifiers = ["Control", "Meta", "Alt", "Shift"];
const aliases = new Map([
  ["ctrl", "Control"], ["control", "Control"], ["cmd", "Meta"], ["command", "Meta"],
  ["meta", "Meta"], ["alt", "Alt"], ["option", "Alt"], ["shift", "Shift"],
]);

function chord(source, apple) {
  const parts = source.toLowerCase().split("+");
  const key = parts.pop();
  const mods = parts.map(part => part === "mod" ? (apple ? "Meta" : "Control") : aliases.get(part));
  if (!/^[a-z0-9]$/.test(key) || !mods.some(mod => mod === "Control" || mod === "Meta" || mod === "Alt") ||
      mods.includes(undefined) || new Set(mods).size !== mods.length) {
    throw Error('Invalid shortcut "' + source + '". Use a modified letter or digit such as mod+k.');
  }
  return [...modifiers.filter(mod => mods.includes(mod)), key.toUpperCase()].join("+");
}

export function screenShortcuts(screen) {
  const platforms = [new Map(), new Map()];
  const templates = [...screen.querySelectorAll("template")];
  for (const template of templates) {
    if (template.content.querySelector(sources)) throw Error("Shortcuts need static screen targets outside templates");
    templates.push(...template.content.querySelectorAll("template"));
  }
  for (const el of screen.querySelectorAll(sources)) {
    if (el.matches(hintSelector)) continue;
    const source = el.getAttribute("data-sdk-shortcut") ?? el.getAttribute("shortcut");
    let target = el;
    if (el.matches("ui-dialog > ui-dialog-trigger")) {
      target = el.firstElementChild;
      if (el.children.length !== 1 || target.localName !== "button") throw Error("A dialog shortcut needs one local button");
    } else if (el.localName === "ui-command-item") {
      if (!el.matches("ui-command > ui-command-list > ui-command-item[value],ui-command > ui-command-list > ui-command-group > ui-command-item[value]") || !el.getAttribute("value")) {
        throw Error("A command shortcut needs a valued item in its palette list");
      }
    } else if (el.localName !== "button") throw Error("A shortcut needs a button, a dialog trigger or a command item");
    if (el.closest("[data-live],template")) throw Error("Shortcuts need static screen targets outside row regions");
    for (const [platform, bindings] of platforms.entries()) {
      const keys = chord(source, platform === 1);
      if (bindings.has(keys)) throw Error('Conflicting screen shortcut "' + source + '" overlaps ' + keys);
      bindings.set(keys, target);
    }
  }
  return platforms;
}

export function bindScreenShortcuts(screen, active, signal) {
  if (!screen.querySelector(sources)) return () => {};
  const doc = screen.ownerDocument;
  const navigator = doc.defaultView?.navigator;
  const apple = /Mac|iPhone|iPad|iPod/.test(navigator?.platform || navigator?.userAgent || "");
  const bindings = screenShortcuts(screen)[Number(apple)];
  for (const [keys, target] of bindings) {
    if (target.hasAttribute("data-sdk-shortcut") || target.parentElement?.matches("ui-dialog-trigger[data-sdk-shortcut]")) target.setAttribute("aria-keyshortcuts", keys);
  }
  function keydown(event) {
    if (!active() || typeof event.key !== "string" || event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
        event.getModifierState?.("AltGraph")) return;
    // Option and Shift can turn a letter or digit into punctuation. A layout's own ASCII letter still wins.
    let letter = event.key.toUpperCase();
    if (!/^[A-Z0-9]$/.test(letter)) {
      if (!/^(Key[A-Z]|Digit[0-9])$/.test(event.code)) return;
      letter = event.code.slice(-1);
    }
    const key = [...modifiers.filter(mod => event.getModifierState(mod)), letter].join("+");
    const target = bindings.get(key);
    if (!target || !screen.contains(target) || target.closest('[inert],[aria-disabled="true"],ui-dialog-trigger[disabled]') || target.matches(":disabled")) return;
    const command = target.localName === "ui-command-item";
    const visible = command ? target.closest("ui-command-list") : target;
    if (!visible || visible.closest("[hidden]") || !visible.checkVisibility({visibilityProperty: true})) return;
    const layers = doc.querySelectorAll('dialog:modal,[aria-modal="true"]');
    for (const layer of layers) {
      if (!layer.contains(target) && !layer.closest("[hidden],[inert]") && layer.checkVisibility({visibilityProperty: true})) return;
    }
    if (command) {
      if (!target.dispatchEvent(new Event("omnishellshortcut", {cancelable: true}))) event.preventDefault();
    } else {
      event.preventDefault();
      target.click();
    }
  }
  doc.addEventListener("keydown", keydown, {signal});
  return () => doc.removeEventListener("keydown", keydown);
}
