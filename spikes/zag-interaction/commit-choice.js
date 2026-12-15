({ event }) => {
  if (event.type !== 'zag-select' || typeof event.detail?.value !== 'string') throw Error('Invalid selection command');
  return { updates: [{ op: 'patch', entity: 'job', id: event.id, row: { choice: event.detail.value } }] };
}
