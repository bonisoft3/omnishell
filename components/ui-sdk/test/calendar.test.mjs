import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {calendarCodec, isCalendarDate} from '../src/calendar.js';
const config = {mode: 'range', today: '2026-10-17', month: '2026-10', locale: 'en-US', timeZone: 'UTC', weekStartsOn: 1};
test('calendar codec refuses impossible dates, partial ranges, bounds, and noncanonical multiple values', () => {
  for (const value of ['2026-02-29', '2026-04-31', '2026-00-01', '0000-01-01', '2026-1-01', '2026-10-17T00:00:00Z']) assert.equal(isCalendarDate(value), false);
  for (const value of ['2024-02-29', '2000-02-29', '0001-01-01', '9999-12-31']) assert.equal(isCalendarDate(value), true);
  const range = calendarCodec({...config, min: '2026-10-01', max: '2026-11-30', minDays: 2, maxDays: 7});
  for (const value of [[], ['2026-10-17'], ['2026-10-18', '2026-10-17'], ['2026-02-30', '2026-03-02'], ['2026-09-30', '2026-10-03'], ['2026-10-17', '2026-10-17'], ['2026-10-17', '2026-10-24']]) {
    assert.equal(range.accepts(value), false);
    assert.throws(() => range.parse(JSON.stringify(value)), /Invalid calendar range/);
  }
  assert.deepEqual(range.parse('["2026-10-17","2026-10-23"]'), ['2026-10-17', '2026-10-23']);
  assert.equal(range.parse('null'), null);
  assert.throws(() => range.parse(null), /JSON string/);
  const single = calendarCodec({...config, mode: 'single'});
  assert.equal(single.parse('"2026-10-17"'), '2026-10-17');
  assert.equal(single.accepts(null), true);
  assert.equal(single.accepts(['2026-10-17']), false);
  const multiple = calendarCodec({...config, mode: 'multiple'});
  assert.deepEqual(multiple.parse('[]'), []);
  assert.equal(multiple.accepts(['2026-10-17', '2026-10-18']), true);
  for (const value of [null, ['2026-10-18', '2026-10-17'], ['2026-10-17', '2026-10-17']]) assert.equal(multiple.accepts(value), false);
});
test('calendar config must make time, locale, and range constraints explicit and consistent', () => {
  for (const change of [{today: undefined}, {month: '2026-13'}, {locale: ''}, {timeZone: 'invalid'}, {weekStartsOn: 7}, {min: '2026-02-30'}, {min: '2026-11-01', max: '2026-10-01'}, {minDays: 8, maxDays: 7}, {mode: 'single', maxDays: 7}]) assert.throws(() => calendarCodec({...config, ...change}));
});

test('pinned range validation terminates at the last representable ISO date', () => {
  const module = new URL('../node_modules/@ui-sdk/core/dist/components/calendar/calendar-model.js', import.meta.url).href;
  const source = `import assert from 'node:assert/strict'; import {isAllowedRange} from ${JSON.stringify(module)};
    const visited = [];
    assert.equal(isAllowedRange('9999-12-30', '9999-12-31', {isUnavailable: date => {visited.push(date); return false;}}), true);
    assert.deepEqual(visited, ['9999-12-30', '9999-12-31']);
    assert.equal(isAllowedRange('9999-12-30', '9999-12-31', {isUnavailable: date => date === '9999-12-31'}), false);`;
  execFileSync(process.execPath, ['--input-type=module', '--eval', source], {timeout: 2_000});
  assert.equal(calendarCodec({...config, maxDays: 7}).accepts(['9999-12-30', '9999-12-31']), true);
});
