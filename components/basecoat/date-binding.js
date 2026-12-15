import {mount} from './mount.js';
import {initialize} from './date-picker.js';
import {bindValue, rowChannel} from '../interaction-adapter.js';
import {isCalendarDate} from './calendar-codec.js';

function bindDate(screen, {signal, store}, name, root, output) {
  const fields = [...root.querySelectorAll('input[type=date]')];
  const range = fields.length === 2;
  const editor = root.querySelector('input[data-date-format]');
  const values = () => range ? JSON.stringify(fields.map(field => field.value).filter(Boolean)) : fields[0].value;
  const accepts = value => {
    if (typeof value !== 'string') return false;
    if (!range) return value === '' || isCalendarDate(value);
    const dates = JSON.parse(value);
    return Array.isArray(dates) && dates.length <= 2 && dates.every(isCalendarDate) &&
      (dates.length < 2 || dates[0] <= dates[1]) && JSON.stringify(dates) === value;
  };
  const channel = rowChannel(screen, store, name, output);
  return bindValue({
    signal, sources: fields.map(field => [field, 'change']), subscribe: channel.subscribe,
    read: () => {
      const date = channel.read();
      if (!accepts(date)) throw Error('Invalid date in ' + output.table + '.' + output.field);
      return date;
    },
    accepts,
    decode: () => editor && !editor.validity.valid || range && !fields[0].value && fields[1].value ? undefined : values(),
    write: date => {
      const dates = range ? JSON.parse(date) : [date];
      fields.forEach((field, index) => { field.value = dates[index] ?? ''; });
      fields[0].dispatchEvent(new Event('change'));
      if (values() !== date) throw Error('Date picker cannot represent its stored date');
    },
    changesOnly: true,
    commit: channel.commit,
  });
}

export function mountDate(screen, environment, name, id, output) {
  return mount(screen, environment, id, 'date-picker', initialize,
    ({root, signal}) => bindDate(screen, {signal, store: environment.store}, name, root, output));
}
