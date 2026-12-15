export type Row = Record<string, unknown>;
export function store() {
  const rows: Record<string, Row[]> = {
    player: [{ id: 'p1', name: 'Bellingham', game_id: 'g1', goals: 2, position: 1 }, { id: 'p2', name: 'Saka', game_id: 'g1', goals: 1, position: 2 }],
    spotlight: [{ id: 'p3', name: 'Martinelli', goals: 1, position: 1 }],
    goal: [{ id: 'goal1', player_id: 'p1', game_id: 'g1', minute: 12 }],
    selection: [{ id: 'p1', state: 'off' }, { id: 'p2', state: 'off' }],
  };
  const subscriptions = new Map<string, Set<() => unknown>>();
  const reads: { table: string; filter: string }[] = [];
  const writes: unknown[] = [];
  const gates = new Map<string, Promise<void>>();
  return {
    rows, reads, writes,
    hold(promise: Promise<void> | undefined, table = 'player') { if (promise) gates.set(table, promise); else gates.delete(table); },
    async query(table: string, _order: unknown, options: { filter?: string } = {}) {
      reads.push({ table, filter: options.filter ?? '' });
      if (gates.has(table)) await gates.get(table);
      return this.answer(table, _order, options);
    },
    answer(table: string, _order: unknown, options: { filter?: string } = {}) {
      const clauses = (options.filter ?? '').split('&').filter(c => c.includes('=eq.'));
      return rows[table].filter(row => clauses.every(c => {
        const [key, value] = c.split('=eq.');
        return String(row[key]) === value;
      })).map(row => ({ ...row })).sort((a, b) => {
        const [field, direction] = String(_order ?? 'position.asc').split('.');
        return (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * (direction === 'desc' ? -1 : 1);
      });
    },
    subscribe(table: string, fn: () => unknown) {
      if (!subscriptions.has(table)) subscriptions.set(table, new Set());
      subscriptions.get(table)!.add(fn);
      return () => subscriptions.get(table)!.delete(fn);
    },
    count(table?: string) { if (table) return subscriptions.get(table)?.size ?? 0; return [...subscriptions.values()].reduce((n, s) => n + s.size, 0); },
    async wake(table: string) { await Promise.all([...subscriptions.get(table) ?? []].map(fn => fn())); },
    async write(table: string, edits: { key: string; row: Row }[], _refused?: unknown, applied?: () => void) {
      for (const edit of edits) {
        writes.push({ table, id: edit.key, patch: edit.row });
        Object.assign(rows[table].find(row => row.id === edit.key)!, edit.row);
      }
      applied?.();
      await this.wake(table);
    },
    async create() { throw new Error('Unexpected create'); },
    async remove() { throw new Error('Unexpected remove'); },
  };
}
