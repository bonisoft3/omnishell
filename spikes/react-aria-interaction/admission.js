import {rebuildDetail} from '../../interpreter/hatch.js';
import {ProgramError} from '../../interpreter/fragment.js';

const shape = {type: 'object', fields: {
  id: {type: 'string', maxLength: 64},
  choice: {type: 'string', maxLength: 64},
  options: {type: 'array', maxItems: 300, items: {type: 'object', fields: {
    value: {type: 'string', maxLength: 64},
    label: {type: 'string', maxLength: 256},
    disabled: {type: 'boolean'},
  }}},
}};

export function admitComboBox(row) {
  if (!row || !Array.isArray(row.options) || row.options.length > shape.fields.options.maxItems) throw new ProgramError('Invalid country admission');
  let admitted;
  try {
    admitted = rebuildDetail(shape, {id: row.id, choice: row.choice, options: row.options.map(option => {
      if (!option || typeof option !== 'object') return option;
      return {value: option.value, label: option.label, disabled: option.disabled === undefined ? false : option.disabled};
    })});
  } catch (cause) {
    throw new ProgramError('Invalid country admission', {cause});
  }
  const keys = new Set(admitted.options.map(option => option.value));
  if (!/^[a-z0-9-]+$/.test(admitted.id) || keys.has('') || keys.size !== admitted.options.length ||
      (admitted.choice !== '' && !keys.has(admitted.choice))) throw new ProgramError('Invalid country admission');
  return admitted;
}
