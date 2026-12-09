// A handler that moves a closed-set column no chart owns or reads: a state
// machine written as patches, which nothing can walk.
({ context }) => ({
  updates: (context.rows.note ?? []).map((note) => ({ op: "patch", entity: "note", id: note.id, row: { mood: "calm" } })),
});
