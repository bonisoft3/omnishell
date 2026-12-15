import source from './compiled.js';
import {ProgramError} from '../../../interpreter/fragment.js';
const parts = ['ComboBox', 'Label', 'Input', 'Button', 'Popover', 'ListBox'];
const propsByPart = {
  ComboBox: {items: 'options', selectedKey: 'choice', onSelectionChange: 'country-select'},
  Label: {}, Input: {}, Button: {label: 'Show countries'}, Popover: {},
  ListBox: {itemKey: 'value', itemText: 'label'},
};
function describe(part, props, ...children) {
  if (!parts.includes(part)) throw new ProgramError('Unknown component');
  const expected = propsByPart[part];
  const supplied = props ?? {};
  for (const key of Reflect.ownKeys(supplied)) {
    const field = Object.getOwnPropertyDescriptor(supplied, key);
    if (typeof key !== 'string' || !Object.hasOwn(expected, key) || !Object.hasOwn(field, 'value') || field.value !== expected[key]) throw new ProgramError('Unsupported component property');
  }
  if (Object.keys(supplied).length !== Object.keys(expected).length) throw new ProgramError('Missing component property');
  return harden({part, props: {...expected}, children});
}
function validate(node, expected) {
  if (!node || node.part !== expected[0] || node.children.length !== expected.length - 1) throw new ProgramError('Invalid component structure');
  for (let index = 1; index < expected.length; index++) {
    const child = expected[index];
    if (typeof child === 'string') {
      if (node.children[index - 1] !== child) throw new ProgramError('Invalid accessible label');
    } else validate(node.children[index - 1], child);
  }
}
export function evaluateTemplate(program = source) {
  const endowments = Object.fromEntries(parts.map(part => [part, part]));
  const compartment = new Compartment({...endowments, describe: harden(describe)});
  // Serialize inside the compartment so authored accessors never reach the host renderer.
  const serialized = compartment.evaluate(`${program}\nJSON.stringify(Authored.default())`);
  if (typeof serialized !== 'string' || serialized.length > 4096) throw new ProgramError('Invalid descriptor size');
  const descriptor = JSON.parse(serialized);
  function rebuild(node) {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object' || !Array.isArray(node.children)) throw new ProgramError('Invalid descriptor');
    if (Object.keys(node).sort().join(',') !== 'children,part,props') throw new ProgramError('Invalid descriptor fields');
    return describe(node.part, node.props, ...node.children.map(rebuild));
  }
  const result = rebuild(descriptor);
  validate(result, ['ComboBox', ['Label', 'Country'], ['Input'], ['Button'], ['Popover', ['ListBox']]]);
  return result;
}
