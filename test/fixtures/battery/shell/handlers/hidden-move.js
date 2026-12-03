// A handler that moves the column the screen's chart owns as its field. In
// the terminal the chart would find its row in a state no arrow took it to,
// and check machines, which walks arrows, would never see the move.
({ context }) => ({
  updates: (context.rows.note ?? []).map((note) => ({ op: "patch", entity: "note", id: note.id, row: { kind: "link" } })),
});
