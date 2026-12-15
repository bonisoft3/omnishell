export const outputManifest = { 'react-aria-combobox': { 'country-select': { type: 'object', fields: { value: { type: 'string', maxLength: 64 } } } } };
export const route = { path: '/', screen: 'jobs', nav: { label: 'Jobs' }, files: { html: 'screen.html', css: 'screen.css', handlers: ['commit-choice.js'] } };
export function fixtureStore() {
  const options = [{ value: 'atlas', label: 'Atlas' }, { value: 'boreal', label: 'Boreal' }, { value: 'cirrus', label: 'Cirrus' }];
  const rows = [{ id: 'j1', name: 'First job', status: 'generating', choice: '', options }, { id: 'j2', name: 'Second job', status: 'generating', choice: '', options }];
  rows.push({ id: 'j3', name: 'Preselected job', status: 'generating', choice: 'boreal', options });
  const project = () => structuredClone(rows.map(row => ({
    ...row, choiceLabel: row.choice ? row.options.find(item => item.value === row.choice).label : '',
  })));
  const listeners = new Set(), writes = [];
  return {
    rows, writes,
    query: async () => project(),
    answer: project,
    subscribe: (_table, fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    count: () => listeners.size,
    async wake() { await Promise.all([...listeners].map(fn => fn())); },
    async patch(table, edits) {
      if (table !== 'job') throw new Error('Unexpected write table');
      for (const edit of edits) {
        if (Object.keys(edit.changes).join() !== 'choice') throw new Error('Unexpected write fields');
        writes.push(structuredClone(edit));
        Object.assign(rows.find(row => row.id === edit.key), edit.changes);
      }
      await this.wake();
    },
    create: async () => { throw new Error('Unexpected create'); },
    remove: async () => { throw new Error('Unexpected remove'); },
  };
}
