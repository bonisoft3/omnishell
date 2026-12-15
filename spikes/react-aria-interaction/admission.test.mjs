import {test} from 'node:test';
import assert from 'node:assert/strict';
import {admitComboBox} from './admission.js';
import {ProgramError} from '../../interpreter/fragment.js';

const row = () => ({id: 'job-1', choice: 'cirrus', status: 'generating', options: [{value: 'cirrus', label: 'Cirrus'}]});
test('admission projects immutable widget data without coercing disabled flags', () => {
  const source = row();
  const result = admitComboBox(source);
  source.options[0].label = 'changed after admission';
  assert.deepEqual(result, {id: 'job-1', choice: 'cirrus', options: [{value: 'cirrus', label: 'Cirrus', disabled: false}]});
  assert(Object.isFrozen(result.options[0]));
  assert.throws(() => admitComboBox({...row(), options: [{...row().options[0], disabled: 'false'}]}), ProgramError);
});
test('deterministic malformed data uses the renderer refusal class', () => {
  const invalid = [
    {...row(), id: undefined}, {...row(), id: 'x'.repeat(65)}, {...row(), id: 'unsafe:id'},
    {...row(), choice: 'missing'}, {...row(), options: [...row().options, ...row().options]},
    {...row(), choice: '', options: [{value: '', label: 'empty key'}]},
    {...row(), options: [{value: 'cirrus', label: 'x'.repeat(257)}]},
    {...row(), options: new Array(1)},
    {...row(), options: Array.from({length: 301}, (_, i) => ({value: String(i), label: String(i)}))},
  ];
  for (const value of invalid) assert.throws(() => admitComboBox(value), ProgramError);
});
test('already-selected disabled values remain readable but missing choices are refused', () => {
  const disabled = {...row(), options: [{...row().options[0], disabled: true}]};
  assert.equal(admitComboBox(disabled).choice, 'cirrus');
  assert.throws(() => admitComboBox({...disabled, options: []}), ProgramError);
});
