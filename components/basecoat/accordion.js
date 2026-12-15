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
const registry = {register(name, selector, init) { if (name === "accordion") initialize = typeof selector === "object" ? selector.init : init; }};
(() => {

  const isDisabled = (details) => {
    const summary = details.querySelector(':scope > summary');
    return details.getAttribute('aria-disabled') === 'true'
      || details.dataset.disabled === 'true'
      || summary?.getAttribute('aria-disabled') === 'true';
  };

  const isMultiple = (root) => root.hasAttribute('data-multiple');

  const closeSiblings = (root, activeDetails) => {
    if (isMultiple(root) || !activeDetails.open) return;
    root.querySelectorAll(':scope > details[open]').forEach((details) => {
      if (details !== activeDetails) details.open = false;
    });
  };

  const initAccordion = (root) => {
    if (root.dataset.accordionInitialized) return;

    const handleClick = (event) => {
      const summary = event.target.closest('summary');
      const details = summary?.closest('details');
      if (!details || details.parentElement !== root || !isDisabled(details)) return;
      event.preventDefault();
    };

    const handleKeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const summary = event.target.closest('summary');
      const details = summary?.closest('details');
      if (!details || details.parentElement !== root || !isDisabled(details)) return;
      event.preventDefault();
    };

    const handleToggle = (event) => {
      const details = event.target;
      if (details.parentElement !== root) return;
      if (isDisabled(details)) {
        details.open = false;
        return;
      }
      closeSiblings(root, details);
    };

    root.addEventListener('click', handleClick);
    root.addEventListener('keydown', handleKeydown);
    root.addEventListener('toggle', handleToggle, true);
    root.querySelectorAll(':scope > details[open]').forEach((details) => closeSiblings(root, details));

    root._destroy = () => {
      root.removeEventListener('click', handleClick);
      root.removeEventListener('keydown', handleKeydown);
      root.removeEventListener('toggle', handleToggle, true);
    };

    root.dataset.accordionInitialized = 'true';
    root.dispatchEvent(new CustomEvent('basecoat:initialized'));
  };

  if (registry) {
    registry.register('accordion', '.accordion:not([data-accordion-initialized])', initAccordion);
  }
})();

export {initialize};
