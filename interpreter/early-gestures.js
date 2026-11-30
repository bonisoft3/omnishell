// What a reader does to a served document before the terminal has its handlers
// on it. Loaded apart from the module graph, which waits for first paint, and
// classic so it asks for nothing. A gesture held here reaches no listener, so a
// half-wired screen cannot answer it and then hear it again; its native default
// still happens. early-replay.js takes the list once the screen is live.
(() => {
  // It arrives on its own schedule: a shell already live must not lose its page to it.
  if (globalThis.__prontoLive) return;
  const TYPES = ["click", "input", "change", "keydown", "submit", "beforeinput", "compositionstart", "compositionupdate", "compositionend"];
  const held = [];
  const editable = (target) => {
    if (target.matches?.("input,textarea,select")) return null;
    const editor = target.closest?.("[contenteditable]");
    return editor && editor.getAttribute("contenteditable") !== "false" ? editor : null;
  };
  const selectionOf = (editor) => {
    const selection = editor.ownerDocument.getSelection();
    const point = (node, offset) => {
      if (!node || !editor.contains(node)) return null;
      const path = [];
      for (let child = node; child !== editor; child = child.parentNode) path.unshift(Array.prototype.indexOf.call(child.parentNode.childNodes, child));
      return { path, offset };
    };
    return {
      anchor: point(selection?.anchorNode, selection?.anchorOffset),
      focus: point(selection?.focusNode, selection?.focusOffset),
    };
  };
  const snapshot = (editor) => ({
    element: editor,
    nodes: [...editor.childNodes].map(node => node.cloneNode(true)),
    ...selectionOf(editor),
  });
  // Selection-only gestures have no input event. Capture their native result
  // without replacing a held draft with markup hydration has already changed.
  const keepSelection = (e) => {
    const anchor = e.type === "selectionchange" ? document.getSelection()?.anchorNode : null;
    const editor = editable(anchor ? anchor.nodeType === 1 ? anchor : anchor.parentElement : e.target);
    const draft = editor && held.findLast(gesture => gesture.editor?.element === editor)?.editor;
    if (!draft || draft.nodes.length !== editor.childNodes.length ||
        !draft.nodes.every((node, index) => node.isEqualNode(editor.childNodes[index]))) return;
    Object.assign(draft, selectionOf(editor));
  };
  const hold = (e) => {
    const form = e.target.closest?.("form[data-action]");
    if (form) {
      if (!form._prontoForm || form.hasAttribute("data-form-pending")) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    // A form the terminal does not submit is the browser's to send.
    if (e.type === "submit" && !e.target.hasAttribute("data-action") && !e.target.hasAttribute("data-on-submit")) return;
    const editor = editable(e.target);
    if (!editor && (e.type === "beforeinput" || e.type.startsWith("composition"))) return;
    e.stopImmediatePropagation();
    // Native editing owns the draft until handoff; a partly bound editor must not
    // also apply beforeinput or replay keys whose editing default already ran.
    if (editor && (e.type === "beforeinput" || e.type.startsWith("composition"))) return;
    if (editor && e.type === "keydown") {
      if (e.key !== "Escape" && !(e.key === "Enter" && (e.ctrlKey || e.metaKey))) return;
      e.preventDefault();
    }
    if (e.type === "submit") e.preventDefault();
    // Only a named key can mean anything once its letter is in the field.
    if (e.type === "keydown" && e.key.length === 1) return;
    const last = held[held.length - 1];
    if (e.type === "input" && last?.type === "input" && last.target === e.target) held.pop();
    held.push({ type: e.type, target: e.target, editor: editor && e.type === "input" ? snapshot(editor) : undefined, inputType: e.inputType, data: e.data, isComposing: e.isComposing, value: e.target.value, key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey });
  };
  for (const type of TYPES) document.addEventListener(type, hold, true);
  for (const type of ["keyup", "pointerup", "selectionchange"]) document.addEventListener(type, keepSelection, true);
  globalThis.__prontoEarlyGestures = () => {
    for (const type of TYPES) document.removeEventListener(type, hold, true);
    for (const type of ["keyup", "pointerup", "selectionchange"]) document.removeEventListener(type, keepSelection, true);
    delete globalThis.__prontoEarlyGestures;
    return held;
  };
})();
