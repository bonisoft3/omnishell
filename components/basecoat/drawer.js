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
const registry = {register(name, selector, init) { if (name === "drawer") initialize = typeof selector === "object" ? selector.init : init; }};
(() => {
  const toMs = (value) => {
    if (!value) return 0;
    const trimmed = value.trim();
    if (trimmed.endsWith('ms')) return parseFloat(trimmed) || 0;
    if (trimmed.endsWith('s')) return (parseFloat(trimmed) || 0) * 1000;
    return parseFloat(trimmed) || 0;
  };

  const maxTransitionMs = (element) => {
    if (!element) return 0;
    const styles = getComputedStyle(element);
    const durations = styles.transitionDuration.split(',').map(toMs);
    const delays = styles.transitionDelay.split(',').map(toMs);
    return Math.max(0, ...durations.map((duration, index) => duration + (delays[index] || delays[0] || 0)));
  };

  const trackKeyboard = (drawer) => {
    const viewport = window.visualViewport;
    if (!viewport || !drawer.matches('.drawer')) return;

    const clear = () => {
      drawer.style.removeProperty('--_drawer-bottom');
      drawer.style.removeProperty('--_drawer-viewport-height');
    };

    const update = () => {
      // Pinch zoom also shrinks the visual viewport. Leave that to the browser.
      if (viewport.scale !== 1 || window.innerHeight - viewport.height < 1) {
        clear();
        return;
      }
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      drawer.style.setProperty('--_drawer-bottom', `${inset}px`);
      drawer.style.setProperty('--_drawer-viewport-height', `${viewport.height}px`);
    };

    const start = (target) => {
      if (!drawer.open || (drawer.hasAttribute('data-side') && drawer.dataset.side !== 'bottom')) return;
      if (!target || !(target.matches('input, textarea') || target.isContentEditable) || target.closest('dialog') !== drawer) return;
      viewport.addEventListener('resize', update);
      viewport.addEventListener('scroll', update);
      update();
    };

    const stop = () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      clear();
    };

    const onFocus = (event) => start(event.target);
    const onClose = () => { if (!drawer.open) stop(); };
    drawer.addEventListener('focusin', onFocus);
    drawer.addEventListener('close', onClose);
    start(document.activeElement);
    return () => {
      stop();
      drawer.removeEventListener('focusin', onFocus);
      drawer.removeEventListener('close', onClose);
    };
  };

  const initDrawer = (drawer) => {
    if (drawer.dataset.drawerInitialized) return;

    const nativeClose = drawer.close.bind(drawer);
    const stopTrackingKeyboard = trackKeyboard(drawer);
    let pointerStartedOnBackdrop = false;
    let closeTimer = null;
    let closeReturnValue = '';

    const finishClose = (returnValue) => {
      window.clearTimeout(closeTimer);
      closeTimer = null;
      drawer.removeAttribute('data-closing');
      nativeClose(returnValue);
    };

    drawer.close = (returnValue = '') => {
      if (!drawer.open) return;
      if (drawer.dataset.closing) return;

      const content = drawer.firstElementChild;
      const duration = maxTransitionMs(content);

      if (duration === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        finishClose(returnValue);
        return;
      }

      closeReturnValue = returnValue;
      drawer.dataset.closing = 'true';
      closeTimer = window.setTimeout(() => finishClose(returnValue), duration + 50);
    };

    const handleCancel = (event) => {
      event.preventDefault();
      drawer.close();
    };

    const handlePointerDown = (event) => {
      pointerStartedOnBackdrop = event.target === drawer;
    };

    const handlePointerUp = (event) => {
      if (pointerStartedOnBackdrop && event.target === drawer) {
        drawer.close();
      }
      pointerStartedOnBackdrop = false;
    };

    drawer.addEventListener('cancel', handleCancel);
    drawer.addEventListener('pointerdown', handlePointerDown);
    drawer.addEventListener('pointerup', handlePointerUp);

    drawer._destroy = () => {
      stopTrackingKeyboard?.();
      // Finish an in-flight close before reinitialization cancels its animation.
      if (closeTimer !== null) finishClose(closeReturnValue);
      drawer.removeAttribute('data-closing');
      drawer.removeEventListener('cancel', handleCancel);
      drawer.removeEventListener('pointerdown', handlePointerDown);
      drawer.removeEventListener('pointerup', handlePointerUp);
      drawer.close = nativeClose;
      delete drawer._destroy;
    };

    drawer.dataset.drawerInitialized = 'true';
    drawer.dispatchEvent(new CustomEvent('basecoat:initialized'));
  };

  if (registry) {
    registry.register('drawer', '.drawer:not([data-drawer-initialized]), .sheet:not([data-drawer-initialized])', initDrawer);
  }
})();

export {initialize};
