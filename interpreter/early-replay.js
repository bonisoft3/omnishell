/** Ends the holding, and hands back what it held. The shell calls this however the mount went:
 * a page that kept holding would answer nothing again, and say nothing of why. */
export function takeEarlyGestures() {
  globalThis.__prontoLive = true;
  return globalThis.__prontoEarlyGestures?.() ?? [];
}

/** Hands what early-gestures.js held to the document, now that it can answer, each
 * gesture settled before the next as a reader's would be. Its default already
 * happened, and a second one would close the popover it opened, or leave the
 * page by a link that is on its way out. */
export async function replayEarlyGestures(doc, settle) {
  for (const gesture of takeEarlyGestures()) {
    const { type, value, editor, inputType, data, isComposing, key, shiftKey, altKey, ctrlKey, metaKey } = gesture;
    const target = editor?.element ?? gesture.target;
    if (!target.isConnected || target.closest("form[data-action]")) continue;
    if (type === "click" && target.closest("a[href]")) continue;
    // A sign-in asks the device with the reader's own click, whose activation
    // a replay does not carry: refused at once, it would read as a device with
    // nothing saved. The reader presses it again, now that it answers.
    if (type === "click" && target.closest("[data-auth-action]")) continue;
    // The binding that adopted this control wrote the row's value over it. A file input's value
    // is not the browser's to take back, and its files stayed.
    if ((type === "input" || type === "change") && typeof value === "string" && target.type !== "file") target.value = value;
    if (editor) {
      target.replaceChildren(...editor.nodes);
      const point = ({ path, offset }) => [path.reduce((node, index) => node.childNodes[index], target), offset];
      if (editor.anchor && editor.focus && doc.activeElement === target) doc.getSelection()?.setBaseAndExtent(...point(editor.anchor), ...point(editor.focus));
    }
    if (type !== "input" && type !== "change") target.addEventListener(type, (e) => e.preventDefault(), { capture: true, once: true });
    const event = editor
      ? new doc.defaultView.InputEvent(type, { bubbles: true, inputType, data, isComposing })
      : Object.assign(new doc.defaultView.Event(type, { bubbles: true, cancelable: true }), { key, shiftKey, altKey, ctrlKey, metaKey });
    target.dispatchEvent(event);
    await settle();
  }
}
