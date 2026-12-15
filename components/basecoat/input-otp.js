/*! MIT License

Copyright (c) 2025 Ronan Berder

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE. */
let initialize;
const registry = {register(name, selector, init) { if (name === "input-otp") initialize = typeof selector === "object" ? selector.init : init; }};
export let restoreValue;
(() => {
  // src/js/internal/form-reset.js
  function onFormReset(input, restore) {
    const controller = new AbortController();
    input.getRootNode().addEventListener("reset", (event) => {
      const form = event.target;
      if (input.form !== form) return;
      setTimeout(() => {
        if (!event.defaultPrevented && !controller.signal.aborted && input.form === form) restore();
      });
    }, { capture: true, signal: controller.signal });
    return () => controller.abort();
  }

  // src/js/input-otp.js
  (() => {
    restoreValue = (root, value) => {
      const input = root.querySelector(':scope > input[type="text"]');
      if (value.length > input.maxLength) throw Error("Stored OTP exceeds its slots");
      const candidate = input.cloneNode(false);
      candidate.value = value;
      if (candidate.value !== value || (candidate.hasAttribute("data-filter") && candidate.validity.patternMismatch)) throw Error("Invalid stored OTP value");
      input.value = value;
      root.refresh();
    };
    function initInputOtp(root) {
      if (root.dataset.inputOtpInitialized) return;
      const input = root.querySelector(':scope > input[type="text"]');
      const slots = [...root.querySelectorAll(":scope > div > div > span")];
      if (!input || !slots.length || input.maxLength !== slots.length) return;
      let value = input.value;
      let start = input.selectionStart;
      let end = input.selectionEnd;
      const refresh = () => {
        const focused = document.activeElement === input;
        const caret = input.selectionStart;
        if (focused && caret === input.selectionEnd && (caret < input.value.length || caret === input.maxLength)) {
          const backward = caret === input.maxLength || caret > 0 && start !== end && caret < end;
          const index = backward ? caret - 1 : caret;
          input.setSelectionRange(index, index + 1, backward ? "backward" : "forward");
        }
        value = input.value;
        start = input.selectionStart;
        end = input.selectionEnd;
        slots.forEach((slot, index) => {
          slot.textContent = value[index] || "";
          const active = focused && (start === end ? index === start : index >= start && index < end);
          slot.toggleAttribute("data-active", active);
          slot.toggleAttribute("data-caret", active && !slot.textContent);
        });
      };
      const onFocus = () => {
        input.setSelectionRange(Math.min(input.value.length, input.maxLength - 1), input.value.length);
        refresh();
      };
      const onInput = (event) => {
        if (input.hasAttribute("data-filter") && input.validity.patternMismatch) {
          input.value = value;
          input.setSelectionRange(start, end);
          event.stopImmediatePropagation();
        }
        refresh();
      };
      const onPasteIOS = (event) => {
        if (event.defaultPrevented || !event.clipboardData || input.readOnly || input.disabled) return;
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain");
        const next = input.value.slice(0, input.selectionStart) + text + input.value.slice(input.selectionEnd);
        input.value = next.slice(0, input.maxLength);
        input.setSelectionRange(Math.min(input.value.length, input.maxLength - 1), input.value.length);
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }));
      };
      const controller = new AbortController();
      const options = { signal: controller.signal };
      input.addEventListener("focus", onFocus, options);
      input.addEventListener("blur", refresh, options);
      input.addEventListener("selectionchange", refresh, options);
      input.addEventListener("input", onInput, { ...options, capture: true });
      if (CSS.supports("-webkit-touch-callout", "none")) input.addEventListener("paste", onPasteIOS, options);
      const removeReset = onFormReset(input, refresh);
      root.refresh = refresh;
      root.dataset.inputOtpInitialized = "true";
      refresh();
      root._destroy = () => {
        removeReset();
        controller.abort();
        slots.forEach((slot) => {
          slot.textContent = "";
          delete slot.dataset.active;
          delete slot.dataset.caret;
        });
        delete root.refresh;
      };
      root.dispatchEvent(new CustomEvent("basecoat:initialized"));
    }
    if (registry) {
      registry.register("input-otp", ".input-otp:not([data-input-otp-initialized])", initInputOtp);
    }
  })();
})();

export {initialize};
