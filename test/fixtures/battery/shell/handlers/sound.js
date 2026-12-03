// A handler with nothing wrong with it: bounded, pure, and answering in the
// shape the role states. Its silence is what tells a run that ran from a run
// that never drew an input. What it writes is the intent column the chart's
// guard reads, which is a fold's to write.
({ context, event }) => {
  const rows = context.rows.note ?? [];
  const chosen = String(event.id ?? "");
  if (chosen === "") return { updates: [] };
  const updates = [];
  for (const note of rows) {
    const want = note.id === chosen ? "yes" : "no";
    if (note.want !== want) {
      updates.push({ op: "patch", entity: "note", id: note.id, row: { want } });
    }
  }
  return { updates };
};
