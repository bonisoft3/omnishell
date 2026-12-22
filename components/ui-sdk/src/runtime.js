import {acquireSDKController} from './sdk-controller.js';
import '@ui-sdk/web/token-input';
import '@ui-sdk/web/trigger-menu';
import '@ui-sdk/web/combobox';
import '@ui-sdk/web/dialog';
import {createCalendarController} from '@ui-sdk/web/calendar';
import {calendarCodec, calendarUnavailable} from './calendar.js';
import {bindValue, elementById, mountInteraction, rowChannel} from '../../interaction-adapter.js';
import {wrapFilter} from './filter.js';
import {boundedOptions, boundedRows} from './options.js';
import {rowOf, validateSlot} from './slot.js';

const name = /^[a-z][a-z0-9_-]*$/;

function checkedValue(value) {
  if (!Array.isArray(value)) throw TypeError('Editor value must be an array');
  for (const item of value) if (typeof item !== 'string') {
    if (!item || typeof item.value !== 'string') throw TypeError('Editor token needs a string value');
    rowOf(item);
  }
  return value;
}

export {elementById};

export function identifiers(spec) {
  if (!name.test(spec?.name ?? '')) throw Error('Component package needs a simple name');
  return {
    bridge: `interaction-${spec.name}-commit`,
    error: `interaction-${spec.name}-error`,
  };
}

function mountTokenEditor({root: editor, signal, onDispose}, screen, {store, callbacks, templateBinding}, spec, ids) {
  const menu = elementById(screen, spec.mentions.element);
  const template = editor.querySelector(':scope > template');
  validateSlot(template);
  const bind = templateBinding(template.content.firstElementChild);
  const filter = wrapFilter(callbacks.filter);
  const errorOutput = elementById(screen, ids.error);
  const previousRender = editor.renderToken;
  const previousTriggers = menu.triggers;
  const render = (token, host) => {
    if (!signal.aborted) bind(host, rowOf(token));
  };
  onDispose(() => {
    menu.open = false;
    menu.triggers = previousTriggers;
    if (editor.renderToken === render) editor.renderToken = previousRender;
    delete editor.dataset.packageReady;
  });
  editor.renderToken = render;
  onDispose(store.subscribe(spec.mentions.table, () => {
    const api = menu.api;
    if (!signal.aborted && api?.isOpen?.() && api.getMatch?.()?.trigger === spec.mentions.char) {
      api.open({trigger: spec.mentions.char});
    }
  }, {}));
  menu.triggers = [{
    char: spec.mentions.char,
    type: spec.mentions.type,
    insert: item => ({
      type: spec.mentions.type,
      value: item.value,
      label: item.label,
      data: {trigger: spec.mentions.char, badge: item.data?.badge ?? ''},
    }),
    items: async (query, {signal: querySignal}) => {
      const lifetime = AbortSignal.any([signal, querySignal]);
      lifetime.throwIfAborted();
      errorOutput.hidden = true;
      errorOutput.textContent = '';
      try {
        const rows = await boundedRows(store, spec.mentions, lifetime, 'Mention')();
        return rows.map(row => {
          if (typeof row.id !== 'string' || typeof row.label !== 'string' || typeof row.badge !== 'string') throw TypeError('Invalid mention row');
          const item = {value: row.id, label: row.label, data: {badge: row.badge}};
          return {item, score: filter(item, query)};
        }).filter(row => row.score > 0).sort((a, b) => Number(b.score) - Number(a.score)).map(row => row.item);
      } catch (error) {
        if (!lifetime.aborted) {
          errorOutput.textContent = `Suggestions unavailable: ${String(error)}`;
          errorOutput.hidden = false;
        }
        throw error;
      }
    },
  }];
  const binding = spec.editor.binding;
  const channel = rowChannel(screen, store, spec.name, {...binding,id:binding.key});
  onDispose(bindValue({
    sources: [[editor, 'valuechange']],
    signal,
    read: channel.read,
    write: value => { editor.value = checkedValue(JSON.parse(value)); },
    subscribe: channel.subscribe,
    decode: event => JSON.stringify(checkedValue(event.detail.value)),
    accepts: () => true,
    commit: channel.commit,
  }));
  editor.dataset.packageReady = 'true';
}

function option(row) {
  if (typeof row.id !== 'string' || typeof row.label !== 'string' || typeof row.badge !== 'string') {
    throw TypeError('Invalid option row');
  }
  return {value: row.id, label: row.label, data: {badge: row.badge}};
}

function mountCombobox({root: combobox, signal, onDispose}, screen, {store, callbacks}, spec, ids) {
  const dialog = elementById(screen, spec.dialog.element);
  if (combobox.localName !== 'ui-combobox') throw Error('SDK combobox needs a ui-combobox root');
  if (dialog.localName !== 'ui-dialog' || !dialog.contains(combobox) || !combobox.closest('ui-dialog-content')) {
    throw Error('SDK combobox must be inside its ui-dialog content');
  }
  const list = [...combobox.querySelectorAll('ui-combobox-list[data-live]')].find(list => list.closest('ui-combobox') === combobox);
  if (!list || list.dataset.live !== spec.options.table) throw Error('SDK combobox needs an authored live option list');
  const binding = spec.binding;
  const channel = rowChannel(screen, store, spec.name, {...binding,id:binding.key});
  const errorOutput = elementById(screen, ids.error);
  const previous = {filter: combobox.filter, items: combobox.items, status: combobox.status};
  const filter = wrapFilter(callbacks.filter);
  const loader = boundedOptions(store, spec.options, signal, option);
  const render = () => {
    const state = loader.getState();
    combobox.items = state.items;
    combobox.status = state.status;
    if (state.error) {
      errorOutput.textContent = `Options unavailable: ${String(state.error)}`;
      errorOutput.hidden = false;
    } else {
      errorOutput.textContent = '';
      errorOutput.hidden = true;
    }
  };
  onDispose(() => {
    combobox.open = false;
    dialog.open = false;
    combobox.filter = previous.filter;
    combobox.items = previous.items;
    combobox.status = previous.status;
    delete combobox.dataset.packageReady;
  });
  onDispose(() => loader.cancel());
  combobox.filter = filter;
  onDispose(loader.subscribe(render));
  onDispose(store.subscribe(spec.options.table, () => loader.reload(), {}));
  render();
  onDispose(bindValue({
    sources: [[combobox, 'valuechange']],
    signal,
    read: () => {
      const value = channel.read();
      if (typeof value !== 'string') throw TypeError('Combobox value must be a string');
      return value;
    },
    write: value => { combobox.value = value; },
    subscribe: channel.subscribe,
    decode: event => event.detail.value,
    accepts: value => typeof value === 'string',
    commit: channel.commit,
  }));
  combobox.dataset.packageReady = 'true';
}

function mountCalendar({root: calendar, signal, onDispose}, screen, {store, callbacks}, spec) {
  if (calendar.localName !== 'ui-calendar') throw Error('SDK calendar needs a ui-calendar root');
  const {unavailable: declaration, ...options} = spec.calendar;
  const codec = calendarCodec(options);
  const unavailable = calendarUnavailable(callbacks, declaration);
  const binding = spec.binding;
  const channel = rowChannel(screen, store, spec.name, {...binding,id:binding.key});
  const {controller, release} = acquireSDKController(calendar, createCalendarController);
  onDispose(release);
  onDispose(() => {
    calendar.unavailable = undefined;
    controller.resetTransient();
    delete calendar.dataset.packageReady;
  });
  Object.assign(calendar, {min: undefined, max: undefined, minDays: undefined, maxDays: undefined, unavailable: undefined}, options);
  onDispose(bindValue({
    sources: [[calendar, 'valuechange']],
    signal,
    read: () => codec.parse(channel.read()),
    write: value => {
      calendar.unavailable = undefined;
      try {
        controller.resetTransient();
        calendar.value = value;
      } finally {
        calendar.unavailable = unavailable;
      }
    },
    subscribe: channel.subscribe,
    decode: event => event.detail.value,
    accepts: codec.accepts,
    equal: (left, right) => JSON.stringify(left) === JSON.stringify(right),
    commit: value => channel.commit(JSON.stringify(value)),
  }));
  calendar.dataset.packageReady = 'true';
}

export function mountPackage(screen, env, spec) {
  const ids = identifiers(spec);
  if (spec?.version !== 1) throw Error('Component package needs version 1');
  if (spec.kind === 'token-editor') return mountInteraction(screen, env.signal, spec.editor.element, scope => mountTokenEditor(scope, screen, env, spec, ids));
  if (spec.kind === 'sdk-calendar') return mountInteraction(screen, env.signal, spec.element, scope => mountCalendar(scope, screen, env, spec));
  if (spec.kind === 'sdk-combobox') return mountInteraction(screen, env.signal, spec.element, scope => mountCombobox(scope, screen, env, spec, ids));
  throw Error(`Unsupported component package kind: ${spec?.kind}`);
}
