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
