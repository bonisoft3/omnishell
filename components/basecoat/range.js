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
const registry = {register(name, selector, init) { if (name === "range") initialize = typeof selector === "object" ? selector.init : init; }};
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

  // src/js/range.js
  (() => {
    function updateRange(element) {
      const min = parseFloat(element.min || "0");
      const max = parseFloat(element.max || "100");
      const value = parseFloat(element.value || "0");
      const percent = max === min ? 0 : (value - min) / (max - min) * 100;
      element.style.setProperty("--slider-value", `${percent}%`);
    }
    restoreValue = (root, value) => {
      const candidate = root.cloneNode(false);
      candidate.value = value;
      if (candidate.value !== value || !candidate.validity.valid) throw Error("Invalid stored range value");
      root.value = value;
      updateRange(root);
    };
    function initRange(element) {
      if (element.dataset.rangeInitialized) return;
      const removeReset = onFormReset(element, () => updateRange(element));
      updateRange(element);
      const handleInput = () => updateRange(element);
      element.addEventListener("input", handleInput);
      element._destroy = () => {
        removeReset();
        element.removeEventListener("input", handleInput);
      };
      element.dataset.rangeInitialized = "true";
    }
    if (registry) {
      registry.register("range", 'input[type="range"]:not([data-range-initialized])', initRange);
    }
  })();
})();

export {initialize};
