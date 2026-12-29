import {insideHostDom} from './dom-ownership.js';

export function bindAction({source, event, decode, actions, signal}) {
  let active = !signal.aborted;
  function receive(input) {
    const action = actions.get(decode(input));
    if (!action) return;
    const result = Promise.resolve().then(() => {
      if (active && !signal.aborted && !input.defaultPrevented) return action();
    });
    if (typeof input.detail?.waitUntil === 'function') input.detail.waitUntil(result.then(outcome => {
      if (outcome && outcome.status && outcome.status !== 'succeeded') throw Error(outcome.reason ?? outcome.status);
    }));
  }
  source.addEventListener(event, receive, {signal});
  return () => {
    active = false;
    source.removeEventListener(event, receive);
  };
}

export function plainCommandButton(source) {
  return source.matches('button:not([type=submit],[type=reset],[commandfor],[command],[popovertarget],[form])') &&
    (!source.closest('form') || source.getAttribute('type') === 'button');
}

export function clickCommand(owns) {
  return {
    event: 'click', owns,
    activated: (source, event) => event.button === 0 && source.contains(event.target) &&
      !source.closest(':disabled,[disabled],[aria-disabled=true],[hidden],[inert],[aria-hidden=true],dialog:not([open]),details:not([open]) > :not(summary)'),
  };
}

export const nativeButtonCommand = clickCommand((screen, source) => {
  if (source.closest('[data-host-dom]') || source.hasAttribute('data-on-click')) return false;
  if (plainCommandButton(source)) return true;
  const dialog = source.closest('dialog[id]');
  return !!dialog && source.matches('button[type=button][command=close]:not([form],[popovertarget])') &&
    source.getAttribute('commandfor') === dialog.id && screen.contains(dialog);
});

const identifier = /^[a-z][a-z0-9_-]*$/;

function staticOnScreen(screen, node) {
  return node?.closest('section.screen') === screen &&
    !node.parentElement.closest('template,[data-live]');
}

export function validateCommandMachine(machine, event, completion) {
  const nodes = new Map();
  function visit(node, path) {
    nodes.set(path, node);
    for (const [name, child] of Object.entries(node.states ?? {})) visit(child, path ? path + '.' + name : name);
  }
  visit(machine, '');
  if (![...nodes.values()].some(node => Object.hasOwn(node.on ?? {}, event))) {
    throw Error('Command needs a same-screen machine handling ' + event);
  }
  if (completion !== undefined) {
    const known = key => typeof completion?.[key] === 'string' && completion[key] !== '' && nodes.has(completion[key]);
    if (!known('success') || !known('failure') || completion.success === completion.failure || Object.keys(completion).length !== 2) {
      throw Error(event + ' completion needs distinct success and failure states in its target machine');
    }
  }
  return nodes;
}

export function resolveCommands(screen, root, commands, profile) {
  if (!profile || !commands || typeof commands !== 'object' || Array.isArray(commands)) throw Error('Unsupported component command declaration');
  const elements = new Map();
  for (const node of screen.querySelectorAll('[id]')) {
    elements.set(node.id, elements.has(node.id) ? null : node);
  }
  const sources = new Set();
  return Object.entries(commands).map(([name, declaration]) => {
    const byId = typeof declaration?.source === 'string' && identifier.test(declaration.source);
    const byValue = typeof declaration?.value === 'string' && declaration.value.length > 0 && profile.sourceByValue;
    if (!identifier.test(name) || !declaration || Object.keys(declaration).length !== (declaration.completion === undefined ? 2 : 3) ||
        typeof declaration.target !== 'string' || !identifier.test(declaration.target) || !(byId || byValue)) {
      throw Error('Invalid component command: ' + name);
    }
    const source = byId ? elements.get(declaration.source) : profile.sourceByValue(root, declaration.value);
    const target = elements.get(declaration.target);
    if (!staticOnScreen(screen, source) || source.matches('[data-live],template') ||
        sources.has(source) || !profile.owns(root, source)) {
      throw Error('Command needs a distinct static source in its component: ' + name);
    }
    sources.add(source);
    const event = 'command-' + name;
    if (!staticOnScreen(screen, target) || !target.matches('[data-machine][data-live]')) {
      throw Error('Command needs a same-screen machine handling ' + event);
    }
    validateCommandMachine(JSON.parse(target.getAttribute('data-machine')), event, declaration.completion);
    return {source, target, event, value: declaration.value, completion: declaration.completion};
  });
}

function untilUnmount(result, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => resolve({status:'canceled', reason:'Command source was unmounted'});
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, {once:true});
    Promise.resolve(result).then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

export function bindCommands(screen, {root, signal}, commands, profile) {
  for (const {source, target, event, value, completion} of resolveCommands(screen, root, commands, profile)) {
    const matchesValue = () => value === undefined || profile.sourceByValue(root, value) === source;
    if (profile.shortcut && source.matches('[shortcut],[data-sdk-shortcut]')) {
      source.addEventListener('omnishellshortcut', input => {
        if (input.target === source && matchesValue() && profile.owns(root, source) && profile.shortcut(root, source)) input.preventDefault();
      }, {signal});
    }
    bindAction({
      source: profile.eventTarget?.(root, source) ?? source, signal, event: profile.event,
      decode: input => matchesValue() && profile.activated(source, input, root) ? event : undefined,
      actions: new Map([[event, () => {
        if (screen.isConnected && staticOnScreen(screen, source) && staticOnScreen(screen, target) &&
            !source.matches('[data-live]') && profile.owns(root, source) && matchesValue()) {
          const request = new CustomEvent(event, {detail:{completion}});
          request.commandResult = null;
          target.dispatchEvent(request);
          const declined = {status:'declined', reason:'Machine did not accept ' + event};
          return untilUnmount(request.commandResult ?? declined, signal).then(outcome => {
            if (!signal.aborted && root.isConnected) root.dispatchEvent(new CustomEvent('commandoutcome', {detail:{command:event.slice(8), ...outcome}}));
            return outcome;
          });
        }
        return {status:'canceled', reason:'Command source or target was detached'};
      }]]),
    });
  }
}

const COPY_WAIT_MS = 10_000;
const COPY_SHOWN_MS = 2_000;
const MOTION = ['animationstart', 'animationiteration', 'animationend', 'animationcancel', 'transitionrun', 'transitionstart', 'transitionend', 'transitioncancel'];

/** Keeps the motion of `buttons` from every handler; answers how to stop. */
function hushMotion(screen, buttons) {
  const moved = event => {
    if (event.target.matches?.(buttons)) event.stopImmediatePropagation();
  };
  for (const type of MOTION) screen.addEventListener(type, moved, true);
  return () => {
    for (const type of MOTION) screen.removeEventListener(type, moved, true);
  };
}

/** A screen's copy buttons: `data-copy="<text>"` puts its text on the
 * clipboard, `data-copy-from="<region id>"` the text of that region's answer to
 * this press. A browser takes a write only from the gesture itself, so one is
 * promised the answer in the click rather than begun when it lands.
 *
 * `mint` names a press, `after` is the screen's clock, and a `held` clock
 * writes nothing. Whether a write landed is the browser's word, which no row
 * records: it is shown on the button for a moment and dispatched to no one,
 * the motion a stylesheet draws it with included, or a reduce that wakes on
 * motion would write what a replay does not. */
export function copyButtons({screen, mint, after, held}) {
  const presses = new WeakMap();
  const open = new Set();

  // Async, so a browser missing half the API refuses like one that says no.
  async function write(text, promised) {
    if (held || text === '') return;
    if (!navigator.userActivation?.isActive) throw new Error('The clipboard is closed to this press');
    if (text !== undefined) return await navigator.clipboard.writeText(text);
    const blob = promised.then(value => new Blob([value], {type: 'text/plain'}));
    blob.catch(() => {});
    await navigator.clipboard.write([new ClipboardItem({'text/plain': blob})]);
  }

  function press(button) {
    presses.get(button)?.drop();
    const {promise, resolve, reject} = Promise.withResolvers();
    promise.catch(() => {});
    const from = button.getAttribute('data-copy-from') ?? undefined;
    const text = from === undefined ? button.getAttribute('data-copy') : undefined;
    const unanswered = () => reject(new Error('No text answered this press'));
    let cancel = () => {};
    let settled = false;
    const end = () => {
      if (!open.delete(mine)) return;
      cancel();
      delete button.dataset.copyState;
    };
    const settle = outcome => {
      if (settled || !open.has(mine)) return;
      settled = true;
      cancel();
      button.dataset.copyState = outcome;
      cancel = after(COPY_SHOWN_MS, end, {kind: 'copy'});
    };
    const mine = {
      from,
      id: from === undefined ? undefined : mint(),
      waiting: from !== undefined,
      answer(value) {
        mine.waiting = false;
        if (value) resolve(value);
        else mine.fail();
      },
      fail() {
        unanswered();
        settle('failed');
      },
      drop() {
        unanswered();
        end();
      },
    };
    presses.set(button, mine);
    open.add(mine);
    button.dataset.copyState = 'pending';
    // A browser may hold a write open, as while it asks its reader.
    cancel = after(COPY_WAIT_MS, mine.fail, {kind: 'copy'});
    if (from === undefined) mine.answer(text);
    write(text, promise).then(() => promise).then(() => settle('copied'), () => settle('failed'));
  }

  const clicked = event => {
    const button = event.target.closest?.('button[data-copy], button[data-copy-from]');
    // Basecoat's code block copies its own code.
    if (button && !insideHostDom(button) && !button.closest('.code-block')) press(button);
  };
  screen.addEventListener('click', clicked, true);
  const stopMotion = hushMotion(screen, 'button[data-copy], button[data-copy-from]');

  return {
    /** The press a button's command is asked under: none for one that copies
     * its own text, whose command says nothing of the copy. */
    of(button) {
      const mine = presses.get(button);
      return mine?.id === undefined ? undefined : mine;
    },
    /** A region was drawn: the presses its own rows answer have their text. */
    drawn(region) {
      const mine = [...open].filter(press => press.waiting && press.from === region.id);
      if (mine.length === 0) return;
      const answers = [region, ...region.querySelectorAll('[data-copy-answer]')].filter(node => node.closest('[data-live]') === region);
      for (const press of mine) {
        const answer = answers.find(node => node.getAttribute('data-copy-answer') === press.id);
        if (answer) press.answer(answer.getAttribute('data-copy'));
      }
    },
    stop() {
      screen.removeEventListener('click', clicked, true);
      stopMotion();
      for (const press of [...open]) press.drop();
    },
  };
}

/** The `type`s of the text fields a paste fills. */
export const PASTED_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'textarea']);

/** A screen's paste buttons: `data-paste="<field>"` puts the clipboard's text
 * in that field of the button's form, told as the reader's own paste is, and a
 * submit button then submits it. With `data-paste-empty` a filled field is left
 * alone, and the press is a plain one. No text, for want of leave or of any,
 * leaves the reader at the field, with what the form says of it. A form waits
 * on one read: submitting it, or another paste, ends the one before.
 *
 * `after` is the screen's clock; a `held` clock reads nothing. As for a copy,
 * the outcome is shown on the button and dispatched to no one. */
export function pasteButtons({screen, after, held}) {
  const open = new Map();

  async function read(field) {
    if (held) throw new Error('A held clock reads no clipboard');
    const text = await navigator.clipboard.readText();
    if (text.trim() === '') throw new Error('The clipboard holds no text');
    if (field.readOnly || field.matches(':disabled')) throw new Error('The field may not be edited');
    return text;
  }

  // What the browser does for a paste of the reader's, and not for a script's.
  function fill(field, text) {
    const kept = field.localName === 'input' ? text.trim() : text;
    field.value = field.maxLength < 0 ? kept : kept.slice(0, field.maxLength);
    field.dispatchEvent(new InputEvent('input', {bubbles: true, inputType: 'insertFromPaste', data: field.value}));
    field.dispatchEvent(new Event('change', {bubbles: true}));
  }

  const keeps = (button, field) => button.hasAttribute('data-paste-empty') && field.value !== '';
  // Enter in a field clicks the form's first submit button, which nobody pressed.
  // That click is the browser's own; a shortcut's is a script's, and a press.
  const entered = (button, event) => event.isTrusted && event.detail === 0 &&
    button.form.contains(button.ownerDocument.activeElement) && button.ownerDocument.activeElement.matches('input');

  function press(button, field) {
    const {form} = button;
    open.get(form)?.end();
    let cancel = () => {};
    const end = () => {
      cancel();
      open.delete(form);
      delete button.dataset.pasteState;
    };
    const mine = {button, end};
    open.set(form, mine);
    button.dataset.pasteState = 'pending';
    const settle = outcome => {
      button.dataset.pasteState = outcome;
      cancel = after(COPY_SHOWN_MS, end, {kind: 'paste'});
    };
    // No limit to the wait: a browser may be asking its reader for leave.
    read(field).then(text => {
      if (open.get(form) !== mine) return;
      // The reader may have typed while the browser asked them.
      if (keeps(button, field)) end();
      else {
        settle('pasted');
        fill(field, text);
      }
      if (button.type === 'submit') form.requestSubmit(button);
    }, () => {
      if (open.get(form) !== mine) return;
      settle('failed');
      if (button.type === 'submit' && !form.checkValidity()) form.requestSubmit(button);
      field.focus();
    });
  }

  const clicked = event => {
    const button = event.target.closest?.('button[data-paste]');
    if (!button || insideHostDom(button)) return;
    const field = [...button.form.elements].find(el => el.name === button.dataset.paste && PASTED_TYPES.has(el.type) && !el.hasAttribute('form'));
    if (keeps(button, field) || entered(button, event)) return;
    event.preventDefault();
    press(button, field);
  };
  // A settled paste submits the form itself, and still shows its outcome.
  const submitted = event => {
    const mine = open.get(event.target);
    if (mine?.button.dataset.pasteState === 'pending') mine.end();
  };
  screen.addEventListener('click', clicked, true);
  screen.addEventListener('submit', submitted, true);
  const stopMotion = hushMotion(screen, 'button[data-paste]');

  return () => {
    screen.removeEventListener('click', clicked, true);
    screen.removeEventListener('submit', submitted, true);
    stopMotion();
    for (const {end} of [...open.values()]) end();
  };
}
