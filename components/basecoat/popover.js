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
const registry = {register(name, selector, init) { if (name === "popover") initialize = typeof selector === "object" ? selector.init : init; }};
(() => {
  const initPopover = (popoverComponent) => {
    if (popoverComponent.dataset.popoverInitialized) return;

    const trigger = popoverComponent.querySelector(':scope > button');
    const content = popoverComponent.querySelector(':scope > [data-popover]');

    if (!trigger || !content) {
      const missing = [];
      if (!trigger) missing.push('trigger');
      if (!content) missing.push('content');
      console.error(`Popover initialisation failed. Missing element(s): ${missing.join(', ')}`, popoverComponent);
      return;
    }

    const initiallyInert = content.inert;
    content.inert = initiallyInert || content.getAttribute('aria-hidden') === 'true';

    const closePopover = (focusOnTrigger = true) => {
      if (trigger.getAttribute('aria-expanded') === 'false') return;
      trigger.setAttribute('aria-expanded', 'false');
      content.inert = true;
      content.setAttribute('aria-hidden', 'true');
      if (focusOnTrigger) {
        trigger.focus();
      }
    };

    const openPopover = () => {
      document.dispatchEvent(new CustomEvent('basecoat:popover', {
        detail: { source: popoverComponent }
      }));

      trigger.setAttribute('aria-expanded', 'true');
      content.inert = false;
      content.setAttribute('aria-hidden', 'false');
      const autofocus = content.querySelector('[autofocus]');
      if (autofocus) autofocus.focus();
      else if (!popoverComponent.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    };

    const handleTriggerClick = () => {
      const isExpanded = trigger.getAttribute('aria-expanded') === 'true';
      if (isExpanded) {
        closePopover();
      } else {
        openPopover();
      }
    };

    const handleEscape = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || trigger.getAttribute('aria-expanded') !== 'true') return;
      const dialog = event.target.closest('dialog[open]');
      if (dialog && popoverComponent.contains(dialog) && dialog.matches(':modal')) return;
      event.preventDefault();
      event.stopPropagation();
      closePopover();
    };

    // A nested widget may stop Tab propagation while allowing native focus traversal.
    const handleTab = (event) => {
      if (event.key !== 'Tab' || trigger.getAttribute('aria-expanded') !== 'true') return;
      requestAnimationFrame(() => {
        if (!popoverComponent.contains(document.activeElement)) closePopover(false);
      });
    };

    const handleDocumentClick = (event) => {
      if (!popoverComponent.contains(event.target)) {
        closePopover(false);
      }
    };

    const handleDocumentPopover = (event) => {
      if (!popoverComponent.contains(event.detail.source)) {
        closePopover(false);
      }
    };

    trigger.addEventListener('click', handleTriggerClick);
    popoverComponent.addEventListener('keydown', handleEscape);
    popoverComponent.addEventListener('keydown', handleTab, true);
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('basecoat:popover', handleDocumentPopover);

    popoverComponent.refresh = () => {
      content.inert = content.getAttribute('aria-hidden') === 'true';
    };

    popoverComponent._destroy = () => {
      content.inert = initiallyInert;
      trigger.removeEventListener('click', handleTriggerClick);
      popoverComponent.removeEventListener('keydown', handleEscape);
      popoverComponent.removeEventListener('keydown', handleTab, true);
      document.removeEventListener('click', handleDocumentClick);
      document.removeEventListener('basecoat:popover', handleDocumentPopover);
      delete popoverComponent.refresh;
    };

    popoverComponent.dataset.popoverInitialized = true;
    popoverComponent.dispatchEvent(new CustomEvent('basecoat:initialized'));
  };

  if (registry) {
    registry.register('popover', {
      selector: '.popover:not([data-popover-initialized])',
      init: initPopover,
      refresh: (el) => el.refresh?.(),
    });
  }
})();

export {initialize};
