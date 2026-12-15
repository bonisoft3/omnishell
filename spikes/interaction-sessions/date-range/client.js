import './node_modules/@ui-sdk/web/browser/web.css';
import '@ui-sdk/web/button';
import '@ui-sdk/web/calendar';
import {isISODate} from '@ui-sdk/core/date';
import {bindValue} from '../../../components/ui-sdk/src/binding.js';

const host = document.querySelector('#mount');
const state = {value: null, commits: []};
const listeners = new Set();

function publish() {
  for (const listener of listeners) listener();
}

function validRange(value) {
  return value === null || (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(isISODate) &&
    value[0] <= value[1]
  );
}

function mount() {
  const signal = new AbortController();
  host.replaceChildren();
  const calendar = document.createElement('ui-calendar');
  calendar.id = 'calendar';
  calendar.setAttribute('data-ivm-row', 'travel-window');
  calendar.setAttribute('aria-label', 'Travel window');
  calendar.mode = 'range';
  calendar.month = '2026-10';
  calendar.locale = 'de-DE';
  calendar.weekStartsOn = 1;
  calendar.timeZone = 'Pacific/Kiritimati';
  calendar.today = '2026-10-17';
  calendar.maxDays = 7;
  host.append(calendar);
  const dispose = bindValue({
    sources: [[calendar, 'valuechange']],
    signal: signal.signal,
    read: () => state.value,
    write: value => { calendar.value = value; },
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    decode: event => event.detail.value,
    accepts: validRange,
    commit: value => {
      state.value = value;
      state.commits.push(value);
      publish();
    },
    equal: (left, right) => JSON.stringify(left) === JSON.stringify(right),
  });
  return {calendar, dispose, signal};
}

let current = mount();
document.querySelector('#preset').addEventListener('click', () => {
  state.value = ['2026-10-18', '2026-10-22'];
  publish();
});
document.querySelector('#remount').addEventListener('click', () => {
  current.dispose();
  current.signal.abort();
  current = mount();
});
window.probe = {
  current: () => current,
  state,
  reset() {
    state.value = null;
    state.commits.length = 0;
    publish();
  },
  set(value) {
    if (!validRange(value)) throw new TypeError('Invalid date range');
    state.value = value;
    publish();
  },
};
