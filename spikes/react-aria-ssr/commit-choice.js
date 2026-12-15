({ event }) => {
  if (event.type !== 'country-select' || typeof event.detail?.value !== 'string') throw Error('Invalid selection command');
  return { updates: [{ op: 'patch', entity: 'job', id: event.id, row: { choice: event.detail.value } }] };
}
