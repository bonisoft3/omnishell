export function interactionCases(config) {
  const cases = [];
  for (const [name, spec] of Object.entries(config.interactions ?? {})) {
    const options = config.seed?.[spec.options.table];
    const bound = config.seed?.[spec.output.table]?.find(row => row.id === spec.output.id);
    if (!Array.isArray(options) || !bound) throw Error(`${name}: missing declared option/output seed`);
    if (!['combobox', 'multiselect'].includes(spec.kind)) throw Error(`${name}: unsupported interaction kind`);
    const ordered = options.filter(option => option.owner === spec.state.id).sort((a, b) => (spec.kind === 'multiselect' ? a.groupOrder - b.groupOrder : 0) || a.order - b.order || a.id.localeCompare(b.id));
    const enabled = ordered.filter(option => !option.disabled);
    for (const target of enabled) {
      if (spec.kind === 'combobox') {
        const visible = enabled.filter(option => option.label.toLowerCase().includes(target.label.toLowerCase()));
        for (const mutation of ['remove', 'disable']) cases.push({
          name: `${name}:${target.id}:${mutation}-before-commit`, kind: spec.kind, spec, target, mutation,
          arrows: visible.findIndex(option => option.id === target.id),
          expected: bound[spec.output.field], initialWrites: spec.output.writes ? bound[spec.output.writes] : undefined,
        });
      } else {
        cases.push({
          name: `${name}:${target.id}:remove-anchor-before-range`, kind: spec.kind, spec, target, mutation: 'remove',
          arrows: enabled.findIndex(option => option.id === target.id),
          rangeKey: enabled.length > 1 && target.id === enabled[0].id ? 'ArrowDown' : 'ArrowUp',
          expected: [target.id], initialWrites: spec.output.writes ? bound[spec.output.writes] : undefined,
        });
      }
    }
  }
  if (cases.length === 0) throw Error('No seeded interaction cases generated');
  return cases;
}
