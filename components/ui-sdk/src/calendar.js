const datePattern = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const day = 86_400_000;

export function isCalendarDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

const callbackName = /^[a-z][a-z0-9_]*$/;

export function calendarUnavailable(callbacks, declaration) {
  if (declaration === undefined) return undefined;
  if (!declaration || typeof declaration !== 'object' || Array.isArray(declaration)) throw TypeError('Calendar unavailable needs a callback declaration');
  if (Object.keys(declaration).some(key => !['callback','inputs'].includes(key))) throw Error('Calendar unavailable has unsupported fields');
  if (typeof declaration.callback !== 'string' || !callbackName.test(declaration.callback)) throw TypeError('Calendar unavailable needs a simple callback name');
  if (!Array.isArray(declaration.inputs) || declaration.inputs.length !== 0) throw TypeError('Calendar unavailable requires explicit zero captures');
  const callback = callbacks?.[declaration.callback];
  if (typeof callback !== 'function') throw Error(`Missing calendar unavailable callback ${declaration.callback}`);
  return date => {
    if (!isCalendarDate(date)) throw TypeError('Calendar unavailable callback needs an ISO date');
    const result = callback(date);
    if (typeof result !== 'boolean') throw TypeError('Calendar unavailable callback must return a boolean');
    return result;
  };
}

export function calendarCodec(config) {
  if (!config || !['single', 'multiple', 'range'].includes(config.mode)) throw TypeError('Calendar needs a declared selection mode');
  if (!isCalendarDate(config.today) || !isCalendarDate(`${config.month}-01`)) throw TypeError('Calendar needs explicit valid today and month');
  if (typeof config.locale !== 'string' || !config.locale || typeof config.timeZone !== 'string' || !config.timeZone) throw TypeError('Calendar needs explicit locale and timeZone');
  new Intl.DateTimeFormat(config.locale, {timeZone: config.timeZone});
  if (!Number.isInteger(config.weekStartsOn) || config.weekStartsOn < 0 || config.weekStartsOn > 6) throw TypeError('Calendar weekStartsOn must be 0 through 6');
  for (const key of ['min', 'max']) if (config[key] !== undefined && !isCalendarDate(config[key])) throw TypeError(`Calendar ${key} must be a valid ISO date`);
  if (config.min && config.max && config.min > config.max) throw TypeError('Calendar min must not exceed max');
  for (const key of ['minDays', 'maxDays']) if (config[key] !== undefined && (config.mode !== 'range' || !Number.isInteger(config[key]) || config[key] < 1)) throw TypeError(`Calendar ${key} requires a positive range length`);
  if (config.minDays && config.maxDays && config.minDays > config.maxDays) throw TypeError('Calendar minDays must not exceed maxDays');
  const date = value => isCalendarDate(value) && (!config.min || value >= config.min) && (!config.max || value <= config.max);
  const accepts = value => {
    if (config.mode === 'single') return value === null || date(value);
    if (config.mode === 'multiple') return Array.isArray(value) && value.length <= 100 && value.every((item, index) => date(item) && (index === 0 || value[index - 1] < item));
    if (value === null) return true;
    if (!Array.isArray(value) || value.length !== 2 || !value.every(date) || value[0] > value[1]) return false;
    const days = (Date.parse(`${value[1]}T00:00:00Z`) - Date.parse(`${value[0]}T00:00:00Z`)) / day + 1;
    return (!config.minDays || days >= config.minDays) && (!config.maxDays || days <= config.maxDays);
  };
  return {
    accepts,
    parse(value) {
      if (typeof value !== 'string') throw TypeError('Calendar output must be a JSON string');
      const decoded = JSON.parse(value);
      if (!accepts(decoded)) throw TypeError(`Invalid calendar ${config.mode} value`);
      return decoded;
    },
  };
}
