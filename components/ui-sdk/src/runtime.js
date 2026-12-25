import {acquireSDKController} from './sdk-controller.js';
import '@ui-sdk/web/token-input';
import '@ui-sdk/web/trigger-menu';
import '@ui-sdk/web/combobox';
import '@ui-sdk/web/dialog';
import {createCalendarController} from '@ui-sdk/web/calendar';
import {calendarCodec, calendarUnavailable} from './calendar.js';
import {bindValue, elementById, mountInteraction, PENDING, rowChannel} from '../../interaction-adapter.js';
import {wrapFilter} from './filter.js';
import {boundedRows, queryOptions, resolveOptionFilter} from './options.js';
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
    queryBridge: `interaction-${spec.name}-query`,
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

function option(row, labelField = 'label') {
  if (typeof row.id !== 'string' || typeof row[labelField] !== 'string') {
    throw TypeError('Invalid option row');
  }
  return {
    value: row.id,
    label: row[labelField],
    ...(typeof row.badge === 'string' ? {data: {badge: row.badge}} : {}),
  };
}

function encodeMembershipValue(value) {
  if (value === '' || /[,()"\\]/.test(value)) {
    return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
  }
  return value;
}

function inFilter(ids) {
  const joined = ids.map(encodeMembershipValue).join(',');
  return `id=in.(${encodeURIComponent(joined)})&limit=${ids.length}`;
}

function parseSelection(raw, maxSelected) {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some(item => typeof item !== 'string')) {
    throw TypeError('Combobox selection must be a JSON string array');
  }
  if (new Set(parsed).size !== parsed.length) {
    throw TypeError('Combobox selection must contain distinct values');
  }
  if (maxSelected !== undefined && parsed.length > maxSelected) {
    throw TypeError('Combobox selection exceeds maxSelected');
  }
  return parsed;
}

function equalArrays(left, right) {
  return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => value === right[index]);
}

function isRemoteDurability(durability) {
  return durability !== undefined && durability !== 'tab';
}

function mountCombobox({root: combobox, signal, onDispose}, screen, {store, callbacks}, spec, ids) {
  const dialog = spec.dialog ? elementById(screen, spec.dialog.element) : null;
  if (combobox.localName !== 'ui-combobox') throw Error('SDK combobox needs a ui-combobox root');
  if (dialog && (dialog.localName !== 'ui-dialog' || !dialog.contains(combobox) || !combobox.closest('ui-dialog-content'))) {
    throw Error('SDK combobox must be inside its ui-dialog content');
  }
  const queryFilter = Boolean(spec.options.queryFilter);
  const ownedLists = [...combobox.querySelectorAll('ui-combobox-list')].filter(list => list.closest('ui-combobox') === combobox);
  if (queryFilter) {
    if (ownedLists.length !== 1 || ownedLists[0].hasAttribute('data-live')) {
      throw Error('SDK combobox query-filtered list cannot carry data-live');
    }
  } else {
    const list = ownedLists.find(candidate => candidate.hasAttribute('data-live'));
    if (!list || list.dataset.live !== spec.options.table) throw Error('SDK combobox needs an authored live option list');
  }
  const multiple = spec.multiple === true;
  const maxSelected = spec.maxSelected;
  const labelField = spec.options.labelField ?? 'label';
  const errorOutput = elementById(screen, ids.error);
  let optionsError = null;
  let labelLookupError = null;
  let bindingError = null;
  let queryBindingError = null;
  let writeRefused = false;
  const syncError = () => {
    const messages = [];
    if (optionsError) messages.push(`Options unavailable: ${String(optionsError)}`);
    if (labelLookupError) messages.push(`Selected labels unavailable: ${String(labelLookupError)}`);
    if (bindingError) messages.push(`Selection unavailable: ${String(bindingError)}`);
    if (queryBindingError) messages.push(`Search unavailable: ${String(queryBindingError)}`);
    if (writeRefused) messages.push('Changes could not be saved.');
    if (messages.length) {
      errorOutput.textContent = messages.join(' ');
      errorOutput.hidden = false;
    } else {
      errorOutput.textContent = '';
      errorOutput.hidden = true;
    }
  };
  const binding = spec.binding;
  const bindingRemote = isRemoteDurability(binding.durability);
  const channel = rowChannel(screen, store, spec.name, {...binding, id: binding.key}, true, {
    allowPending: bindingRemote,
    missingDefault: bindingRemote ? (multiple ? '[]' : '') : undefined,
    signal,
    onError: error => {
      bindingError = error;
      syncError();
    },
  });
  const previous = {
    filter: combobox.filter,
    items: combobox.items,
    status: combobox.status,
    itemToLabel: combobox.itemToLabel,
    multiple: combobox.multiple,
    maxSelected: combobox.maxSelected,
  };
  const filter = typeof callbacks?.filter === 'function'
    ? wrapFilter(callbacks.filter)
    : (spec.options.filterMode === 'contains' || spec.options.filterMode === 'startsWith')
    ? spec.options.filterMode
    : false;
  const MAX_EXTRA_LABELS = 256;
  const knownLabels = new Map();
  let currentSelection = [];
  let currentQueryText = '';
  let lastQueryValue = null;
  let labelLookupController = null;
  const remoteOptions = isRemoteDurability(spec.options.durability);
  const liveOptions = spec.options.durability === 'live' || spec.options.durability === 'offline';
  let unsubscribeSelectedLabels = () => {};
  let subscribedOffPageKey = '';
  const setKnownLabel = (id, label) => {
    knownLabels.delete(id);
    knownLabels.set(id, label);
  };
  const pruneKnownLabels = (items) => {
    const keep = new Set(currentSelection);
    for (const item of items ?? []) keep.add(item.value);
    let extra = 0;
    for (const id of [...knownLabels.keys()].reverse()) {
      if (keep.has(id)) continue;
      if (extra < MAX_EXTRA_LABELS) {
        extra++;
      } else {
        knownLabels.delete(id);
      }
    }
  };
  const selectedDisplayLabel = () => {
    const id = currentSelection[0];
    if (!id) return '';
    return combobox.items?.find(entry => entry.value === id)?.label ?? knownLabels.get(id) ?? id;
  };
  const makeItemToLabel = () => {
    const snapshot = new Map();
    for (const id of currentSelection) {
      if (knownLabels.has(id)) snapshot.set(id, knownLabels.get(id));
    }
    return item => {
      if (typeof item === 'string') {
        const current = combobox.items?.find(entry => entry.value === item);
        return current?.label ?? snapshot.get(item) ?? item;
      }
      return item?.label ?? snapshot.get(item?.value) ?? String(item?.value ?? '');
    };
  };
  const hasOffPageSelectedLabel = (items) => {
    const present = new Set((items ?? []).map(item => item.value));
    return currentSelection.some(id => !present.has(id));
  };
  const syncItemToLabel = (items, retrigger = false) => {
    combobox.itemToLabel = hasOffPageSelectedLabel(items) ? makeItemToLabel() : undefined;
    if (retrigger && Array.isArray(items)) combobox.items = [...items];
  };
  const syncSelectedSubscription = (items) => {
    if (!liveOptions || signal.aborted) return;
    const present = new Set((items ?? []).map(item => item.value));
    const offPageIds = [...new Set(currentSelection.filter(id => !present.has(id)))].sort();
    const key = offPageIds.join('\0');
    if (key === subscribedOffPageKey) return;
    unsubscribeSelectedLabels();
    unsubscribeSelectedLabels = () => {};
    subscribedOffPageKey = key;
    if (offPageIds.length > 0) {
      unsubscribeSelectedLabels = store.subscribe(
        spec.options.table,
        () => {
          if (!signal.aborted) ensureLabels(currentSelection, true);
        },
        {filter: inFilter(offPageIds)},
      );
    }
  };
  const ensureLabels = (values, forceOffPage = false) => {
    labelLookupController?.abort();
    labelLookupController = null;
    currentSelection = values;
    pruneKnownLabels(combobox.items);
    syncSelectedSubscription(combobox.items);
    const present = new Set((combobox.items ?? []).map(item => item.value));
    const missing = (forceOffPage || liveOptions)
      ? values.filter(value => !present.has(value))
      : values.filter(value => !knownLabels.has(value));
    const wantCustom = hasOffPageSelectedLabel(combobox.items);
    if (wantCustom || combobox.itemToLabel !== undefined) {
      syncItemToLabel(combobox.items, missing.length === 0 && wantCustom);
    }
    if (missing.length === 0) {
      if (labelLookupError !== null) {
        labelLookupError = null;
        syncError();
      }
      return;
    }
    const controller = new AbortController();
    labelLookupController = controller;
    const lookupSignal = AbortSignal.any([signal, controller.signal]);
    store.query(spec.options.table, null, {filter: inFilter(missing)}, lookupSignal).then(rows => {
      if (lookupSignal.aborted) return;
      const returned = new Set();
      let changed = false;
      for (const row of rows) {
        const mapped = option(row, labelField);
        returned.add(mapped.value);
        if (knownLabels.get(mapped.value) !== mapped.label) changed = true;
        setKnownLabel(mapped.value, mapped.label);
      }
      for (const id of missing) {
        if (!returned.has(id) && knownLabels.delete(id)) changed = true;
      }
      labelLookupError = null;
      syncError();
      pruneKnownLabels(combobox.items);
      if (changed) syncItemToLabel(combobox.items, true);
    }, error => {
      if (!lookupSignal.aborted) {
        labelLookupError = error;
        syncError();
      }
    });
  };
  const overflow = spec.options.overflow ?? 'error';
  const order = spec.options.order ?? null;
  let queryAdmitted = !queryFilter;
  let pendingOffPageRefresh = false;
  const loaderOptions = {
    table: spec.options.table,
    filter: spec.options.filter ?? '',
    order,
    limit: spec.options.limit,
    overflow,
    resolveFilter: queryFilter
      ? () => {
        if (currentQueryText === '' && spec.options.emptyFilter !== undefined) return spec.options.emptyFilter;
        return (spec.options.filter ?? '').replaceAll('{query}', encodeURIComponent(currentQueryText));
      }
      : undefined,
  };
  const loader = queryOptions(store, loaderOptions, signal, row => option(row, labelField), {immediate: !queryFilter});
  const render = () => {
    const state = loader.getState();
    let selectedLabelChanged = false;
    const selectedSet = new Set(currentSelection);
    const present = new Set();
    for (const item of state.items) {
      present.add(item.value);
      if (knownLabels.get(item.value) !== item.label && selectedSet.has(item.value)) {
        selectedLabelChanged = true;
      }
      setKnownLabel(item.value, item.label);
    }
    pruneKnownLabels(state.items);
    if (currentSelection.every(id => present.has(id))) {
      labelLookupController?.abort();
      labelLookupController = null;
      labelLookupError = null;
    }
    if (selectedLabelChanged || hasOffPageSelectedLabel(state.items) || combobox.itemToLabel !== undefined) {
      syncItemToLabel(state.items, false);
    }
    combobox.items = state.items;
    combobox.status = state.status;
    optionsError = state.error ?? null;
    syncError();
    syncSelectedSubscription(state.items);
    if (pendingOffPageRefresh && state.status !== 'loading') {
      pendingOffPageRefresh = false;
      if (currentSelection.some(id => !present.has(id))) {
        ensureLabels(currentSelection, true);
      }
    }
  };
  let unsubscribeOptions = () => {};
  let optionsSubscribed = false;
  let queryChannel = null;
  const onOptionsChange = () => {
    if (queryAdmitted) {
      pendingOffPageRefresh = true;
      loader.reload();
    } else if (currentSelection.some(id => !(combobox.items ?? []).some(item => item.value === id))) {
      ensureLabels(currentSelection, true);
    }
  };
  const subscribeOptions = () => {
    unsubscribeOptions();
    optionsSubscribed = false;
    if (!queryAdmitted || signal.aborted) {
      unsubscribeOptions = () => {};
      return;
    }
    const subOpts = remoteOptions
      ? (() => {
        const effectiveFilter = resolveOptionFilter(loaderOptions);
        return {
          ...(effectiveFilter ? {filter: effectiveFilter} : {}),
          ...(order ? {order} : {}),
          ...(spec.query ? {reads: [spec.query.table]} : {}),
        };
      })()
      : {};
    unsubscribeOptions = store.subscribe(spec.options.table, onOptionsChange, subOpts);
    optionsSubscribed = true;
  };
  const commitQuery = (value) => {
    if (!queryChannel || lastQueryValue === null || value === lastQueryValue) return;
    lastQueryValue = value;
    currentQueryText = value;
    queryAdmitted = true;
    queryChannel.commit(value);
    if (queryFilter) {
      if (!optionsSubscribed || remoteOptions) subscribeOptions();
      loader.reload();
    }
  };
  onDispose(() => {
    unsubscribeOptions();
    unsubscribeOptions = () => {};
    unsubscribeSelectedLabels();
    unsubscribeSelectedLabels = () => {};
    subscribedOffPageKey = '';
    optionsSubscribed = false;
    labelLookupController?.abort();
    combobox.open = false;
    if (dialog) dialog.open = false;
    combobox.filter = previous.filter;
    combobox.items = previous.items;
    combobox.status = previous.status;
    combobox.itemToLabel = previous.itemToLabel;
    combobox.multiple = previous.multiple;
    combobox.maxSelected = previous.maxSelected;
    delete combobox.dataset.packageReady;
  });
  onDispose(() => loader.cancel());
  combobox.multiple = multiple;
  if (maxSelected !== undefined) combobox.maxSelected = maxSelected;
  combobox.itemToLabel = undefined;
  combobox.filter = filter;
  onDispose(loader.subscribe(render));
  subscribeOptions();
  render();
  onDispose(bindValue({
    sources: [[combobox, 'valuechange']],
    signal,
    read: () => {
      const value = channel.read();
      if (value === PENDING) return PENDING;
      if (multiple) return parseSelection(value, maxSelected);
      if (typeof value !== 'string') throw TypeError('Combobox value must be a string');
      return value;
    },
    write: value => {
      if (bindingError !== null) {
        bindingError = null;
        syncError();
      }
      combobox.value = value;
      ensureLabels(multiple ? value : (value ? [value] : []));
    },
    subscribe: channel.subscribe,
    decode: event => {
      if (!multiple && event.detail?.value === null && (event.detail?.reason === 'clear-press' || event.detail?.reason === 'input-change')) {
        return '';
      }
      return event.detail.value;
    },
    accepts: value => multiple
      ? Array.isArray(value) && value.every(item => typeof item === 'string') && new Set(value).size === value.length && (maxSelected === undefined || value.length <= maxSelected)
      : typeof value === 'string',
    equal: multiple ? equalArrays : Object.is,
    commit: value => {
      const nextSelection = multiple ? value : (value ? [value] : []);
      ensureLabels(nextSelection);
      channel.commit(multiple ? JSON.stringify(value) : value);
      if (!multiple) commitQuery('');
    },
  }));
  if (spec.query) {
    const queryRemote = isRemoteDurability(spec.query.durability);
    queryChannel = rowChannel(screen, store, spec.name, {...spec.query, id: spec.query.key}, true, {
      suffix: 'query',
      allowPending: queryRemote,
      missingDefault: queryRemote ? '' : undefined,
      signal,
      onError: error => {
        queryBindingError = error;
        syncError();
      },
    });
    onDispose(bindValue({
      sources: [[combobox, 'querychange']],
      signal,
      acceptsEvent: event => !event.detail?.composing && event.detail?.reason !== 'imperative' && event.detail?.reason !== 'reset',
      read: () => {
        const value = queryChannel.read();
        if (value === PENDING) return PENDING;
        if (typeof value !== 'string') throw TypeError('Combobox query must be a string');
        return value;
      },
      write: value => {
        if (queryBindingError !== null) {
          queryBindingError = null;
          syncError();
        }
        const initial = lastQueryValue === null;
        const changed = !initial && value !== lastQueryValue;
        lastQueryValue = value;
        currentQueryText = value;
        if (multiple || value !== '') {
          combobox.query = value;
        } else if (currentSelection.length === 0) {
          combobox.query = '';
        } else if (changed) {
          combobox.query = selectedDisplayLabel();
        }
        if (queryFilter) {
          const first = !queryAdmitted;
          queryAdmitted = true;
          if (first || changed) {
            if (!optionsSubscribed || remoteOptions) subscribeOptions();
            loader.reload();
          }
        }
      },
      subscribe: queryChannel.subscribe,
      decode: event => {
        if (!multiple && event.detail?.reason !== 'input-change' && event.detail?.reason !== 'clear-press') return '';
        return event.detail?.value;
      },
      accepts: value => typeof value === 'string',
      changesOnly: true,
      commit: commitQuery,
    }));
    combobox.addEventListener('openchange', event => {
      if (!multiple && event.detail?.value === false && currentSelection.length > 0 && event.detail?.reason !== 'imperative') {
        queueMicrotask(() => {
          if (!signal.aborted && !event.defaultPrevented && currentSelection.length > 0) {
            commitQuery('');
          }
        });
      }
    }, {signal});
  }
  if (spec.state) {
    const syncState = () => {
      const row = store.answer(spec.state.table)?.find(candidate => candidate.id === spec.state.key);
      writeRefused = row?.phase === 'refused';
      syncError();
    };
    onDispose(store.subscribe(spec.state.table, syncState, {}));
    syncState();
  }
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

// The row's form reads and submits a repeated combobox and the live list
// renders its options, so the mount owns only the popups left open.
function mountRepeatedCombobox(screen, {signal}, spec) {
  if (!name.test(spec.repeated)) throw Error('Repeated combobox needs a simple marker');
  if (signal.aborted) return () => {};
  const dispose = () => {
    signal.removeEventListener('abort', dispose);
    for (const root of screen.querySelectorAll(`ui-combobox[data-sdk-repeated="${spec.repeated}"]`)) root.open = false;
  };
  signal.addEventListener('abort', dispose, {once: true});
  return dispose;
}

export function mountPackage(screen, env, spec) {
  const ids = identifiers(spec);
  if (spec?.version !== 1) throw Error('Component package needs version 1');
  if (spec.kind === 'token-editor') return mountInteraction(screen, env.signal, spec.editor.element, scope => mountTokenEditor(scope, screen, env, spec, ids));
  if (spec.kind === 'sdk-calendar') return mountInteraction(screen, env.signal, spec.element, scope => mountCalendar(scope, screen, env, spec));
  if (spec.kind === 'sdk-combobox' && spec.repeated !== undefined) return mountRepeatedCombobox(screen, env, spec);
  if (spec.kind === 'sdk-combobox') return mountInteraction(screen, env.signal, spec.element, scope => mountCombobox(scope, screen, env, spec, ids));
  throw Error(`Unsupported component package kind: ${spec?.kind}`);
}
