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
const registry = {register(name, selector, init) { if (name === "code-block") initialize = typeof selector === "object" ? selector.init : init; }};
(() => {
  function initCodeBlock(root) {
    if (root.dataset.codeBlockInitialized) return;
    const code = root.querySelector(':scope > pre > code');
    if (!code || !root.querySelector('button[data-copy]')) return;

    const existingStatus = root.querySelector(':scope > output');
    const status = existingStatus || document.createElement('output');
    if (!existingStatus) root.append(status);
    let timer;
    let active = true; let request = 0;
    const reset = () => {
      root.querySelectorAll('button[data-copy]').forEach(button => delete button.dataset.copied);
      status.textContent = '';
    };
    const onClick = async (event) => {
      if (!event.isTrusted || !navigator.userActivation.isActive) return;
      const button = event.target.closest('button[data-copy]');
      if (!button || button.closest('.code-block') !== root || button.disabled) return;
      const current = ++request;
      clearTimeout(timer);
      reset();
      try {
        await navigator.clipboard.writeText(code.textContent);
        if (!active || current !== request || !root.isConnected) return;
        button.dataset.copied = 'true';
        status.textContent = 'Copied to clipboard.';
        timer = setTimeout(reset, 2000);
      } catch (_) {
        if (active && current === request && root.isConnected) status.textContent = 'Could not copy. Select the code and copy it manually.';
      }
    };
    reset();
    root.addEventListener('click', onClick);
    root.dataset.codeBlockInitialized = 'true';
    root._destroy = () => {
      active = false;
      clearTimeout(timer);
      root.removeEventListener('click', onClick);
      reset();
      if (!existingStatus) status.remove();
    };
    root.dispatchEvent(new CustomEvent('basecoat:initialized'));
  }

  if (registry) {
    registry.register('code-block', '.code-block:not([data-code-block-initialized])', initCodeBlock);
  }
})();

export {initialize};
