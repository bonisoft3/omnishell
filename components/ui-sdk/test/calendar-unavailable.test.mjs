import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../../interpreter/vendor/ses.umd.min.js';
import {evaluateRole} from '../../../interpreter/jessie.js';
import {calendarUnavailable} from '../src/calendar.js';

test('calendar unavailable predicates use a named zero-capture callback and scalar ISO dates only', async () => {
  const callback = await evaluateRole('date => typeof document === "undefined" && typeof fetch === "undefined" && date === "2026-10-19"', 'callback');
  const unavailable = calendarUnavailable({booked: callback}, {callback: 'booked', inputs: []});
  assert.equal(unavailable('2026-10-19'), true);
  assert.equal(unavailable('2026-10-18'), false);
  assert.throws(() => unavailable('2026-02-30'), /ISO date/);
  for (const declaration of [null, {callback: 'booked'}, {callback: 'booked', inputs: ['row']}, {callback: 'missing', inputs: []}, {callback: 'booked', inputs: [], extra: true}]) {
    assert.throws(() => calendarUnavailable({booked: () => true}, declaration));
  }
  assert.throws(() => calendarUnavailable({booked: () => 'true'}, {callback: 'booked', inputs: []})('2026-10-19'), /boolean/);
});
